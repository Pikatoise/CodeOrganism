#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <cor.h>
#include <corprof.h>
#include <wrl/client.h>

#include <algorithm>
#include <array>
#include <atomic>
#include <cstdint>
#include <cstring>
#include <mutex>
#include <new>
#include <string_view>
#include <vector>

#include "CoreClrProfilerInfo.h"
#include "ProfilerChannel.h"
#include "ProfilerCallbacks.h"

namespace
{
using Microsoft::WRL::ComPtr;

// The collector passes the selected process identity through the local diagnostics IPC.
constexpr GUID ProfilerClassId = { 0xd0f24cb1, 0x9a88, 0x4205, { 0xb4, 0x8c, 0xea, 0x57, 0xa2, 0x3e, 0x91, 0x3f } };
constexpr DWORD BlockInlining = 1;
constexpr size_t MaxProcessCounters = 8192;
constexpr size_t CounterStripeCount = 32;
constexpr std::uint64_t UnixEpochFileTime = 116444736000000000ULL;

struct Counter
{
    std::atomic<bool> active{false};
};

// IL from an active frame may outlive RequestRevert. These addresses are never reused.
std::array<Counter, MaxProcessCounters> counters;
std::atomic<size_t> nextCounter{0};

struct alignas(64) CounterStripe
{
    SRWLOCK gate = SRWLOCK_INIT;
    std::array<BYTE, 64 - sizeof(SRWLOCK)> padding{};
    std::array<std::uint64_t, MaxProcessCounters> counts{};
};

std::array<CounterStripe, CounterStripeCount> counterStripes;

class CounterBoundary
{
public:
    CounterBoundary()
    {
        for (auto& stripe : counterStripes) AcquireSRWLockExclusive(&stripe.gate);
    }

    ~CounterBoundary()
    {
        for (auto stripe = counterStripes.rbegin(); stripe != counterStripes.rend(); ++stripe)
            ReleaseSRWLockExclusive(&stripe->gate);
    }

    CounterBoundary(const CounterBoundary&) = delete;
    CounterBoundary& operator=(const CounterBoundary&) = delete;

    std::uint64_t Count(const Counter* counter) const
    {
        const auto slot = static_cast<size_t>(counter - counters.data());
        std::uint64_t total = 0;
        for (const auto& stripe : counterStripes) total += stripe.counts[slot];
        return total;
    }
};

void STDMETHODCALLTYPE CountEntry(Counter* counter)
{
    if (!counter->active.load(std::memory_order_relaxed)) return;
    // Windows thread IDs usually leave the lowest two bits clear.
    auto& stripe = counterStripes[(GetCurrentThreadId() >> 2) % CounterStripeCount];
    AcquireSRWLockExclusive(&stripe.gate);
    if (counter->active.load(std::memory_order_relaxed))
        ++stripe.counts[static_cast<size_t>(counter - counters.data())];
    ReleaseSRWLockExclusive(&stripe.gate);
}

std::int64_t UnixTimeMilliseconds()
{
    FILETIME time{};
    GetSystemTimePreciseAsFileTime(&time);
    const auto fileTime = (std::uint64_t{time.dwHighDateTime} << 32) | time.dwLowDateTime;
    return static_cast<std::int64_t>((fileTime - UnixEpochFileTime) / 10000);
}

template <class T>
T Read(const BYTE* bytes)
{
    T value{};
    std::memcpy(&value, bytes, sizeof(value));
    return value;
}

template <class T>
void Write(BYTE* bytes, T value)
{
    std::memcpy(bytes, &value, sizeof(value));
}

// Preserve original branch displacements. Method bodies with extra sections need EH offset rewriting.
bool GetBodyLayout(const BYTE* body, ULONG size, ULONG& headerSize, ULONG& codeSize)
{
    if (!size) return false;
    if ((body[0] & 3) == CorILMethod_TinyFormat)
    {
        headerSize = 1;
        codeSize = body[0] >> 2;
    }
    else if ((body[0] & 3) == CorILMethod_FatFormat && size >= 12 && !(body[0] & CorILMethod_MoreSects))
    {
        headerSize = (body[1] >> 4) * 4;
        codeSize = Read<ULONG>(body + 4);
        if (headerSize != 12) return false;
    }
    else return false;

    return codeSize > 0 && codeSize <= 65536 && headerSize + codeSize <= size;
}

bool IsSelectedProcess(const AttachRequest& request)
{
    FILETIME created{}, exited{}, kernel{}, user{};
    if (request.pid != GetCurrentProcessId() ||
        !GetProcessTimes(GetCurrentProcess(), &created, &exited, &kernel, &user))
        return false;

    const auto creationTime = (std::uint64_t{created.dwHighDateTime} << 32) | created.dwLowDateTime;
    return request.creationTime == creationTime;
}

struct Method
{
    ModuleID module = 0;
    mdMethodDef token = 0;
    GUID moduleVersion{};
    bool noInlining = false;
    bool requested = false;
    bool rewritten = false;
    bool failed = false;
    bool eligible = false;
    FunctionID function = 0;
    Counter* counter = nullptr;
    wchar_t moduleName[NameLength]{};
    wchar_t methodName[NameLength]{};
};

class Profiler final : public ProfilerCallbacks
{
public:
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id, void** result) override
    {
        if (!result) return E_POINTER;
        *result = nullptr;
        if (id != __uuidof(IUnknown) && id != __uuidof(ICorProfilerCallback) &&
            id != __uuidof(ICorProfilerCallback2) && id != __uuidof(ICorProfilerCallback3) &&
            id != __uuidof(ICorProfilerCallback4))
            return E_NOINTERFACE;
        *result = static_cast<ICorProfilerCallback4*>(this);
        AddRef();
        return S_OK;
    }

    ULONG STDMETHODCALLTYPE AddRef() override { return ++references; }

    ULONG STDMETHODCALLTYPE Release() override
    {
        const auto remaining = --references;
        if (!remaining) delete this;
        return remaining;
    }

    HRESULT STDMETHODCALLTYPE Initialize(IUnknown*) override { return E_NOTIMPL; }

    HRESULT STDMETHODCALLTYPE InitializeForAttach(IUnknown* runtime, void* data, UINT size) override
    {
        if (!data || (size != sizeof(AttachRequest) && size != sizeof(ScopedAttachRequest))) return E_INVALIDARG;
        AttachRequest request{};
        std::memcpy(&request, data, sizeof(request));
        scoped = size == sizeof(ScopedAttachRequest);
        if (request.version != (scoped ? 3u : 2u)) return E_INVALIDARG;
        if (scoped)
        {
            std::memcpy(&scope, data, sizeof(scope));
            if (scope.durationSeconds < 1 || scope.durationSeconds > 120 ||
                !scope.assemblyFile[0] || scope.assemblyFile[std::size(scope.assemblyFile) - 1] ||
                scope.typeName[std::size(scope.typeName) - 1] ||
                (scope.methodToken && (TypeFromToken(scope.methodToken) != mdtMethodDef ||
                    RidFromToken(scope.methodToken) == 0 || scope.moduleVersion == GUID{})))
                return E_INVALIDARG;
        }
        if (!IsSelectedProcess(request)) return E_ACCESSDENIED;
        const auto queried = runtime->QueryInterface(IID_PPV_ARGS(&info));
        if (FAILED(queried)) return queried;
        USHORT major = 0;
        COR_PRF_RUNTIME_TYPE runtimeType{};
        const auto identified = info->GetRuntimeInformation(nullptr, &runtimeType, &major,
            nullptr, nullptr, nullptr, 0, nullptr, nullptr);
        if (FAILED(identified) || runtimeType != COR_PRF_CORE_CLR || major != 10)
            return HRESULT_FROM_WIN32(ERROR_NOT_SUPPORTED);
        wchar_t mappingName[80] = L"Local\\CodeOrganism.Profiler.";
        if (!StringFromGUID2(request.nonce, mappingName + wcslen(mappingName),
            static_cast<int>(std::size(mappingName) - wcslen(mappingName))))
            return E_INVALIDARG;
        collector = OpenProcess(SYNCHRONIZE, FALSE, request.collectorPid);
        if (!collector) return HRESULT_FROM_WIN32(GetLastError());
        mapping = OpenFileMappingW(FILE_MAP_WRITE, FALSE, mappingName);
        if (!mapping) return HRESULT_FROM_WIN32(GetLastError());
        const auto mappingSize = sizeof(Checkpoint) + (scoped ? sizeof(CallProfileCoverage) : 0);
        checkpoint = static_cast<Checkpoint*>(MapViewOfFile(mapping, FILE_MAP_WRITE, 0, 0, mappingSize));
        if (!checkpoint) return HRESULT_FROM_WIN32(GetLastError());

        return info->SetEventMask(COR_PRF_MONITOR_MODULE_LOADS | COR_PRF_MONITOR_JIT_COMPILATION | COR_PRF_ENABLE_REJIT);
    }

    HRESULT STDMETHODCALLTYPE ProfilerAttachComplete() override
    {
        HMODULE self = nullptr;
        // Reverted code can still return to the native callback from an active JIT version.
        if (!GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_PIN,
            reinterpret_cast<LPCWSTR>(&CountEntry), &self))
            return HRESULT_FROM_WIN32(GetLastError());
        AddRef();
        const auto worker = CreateThread(nullptr, 0, &Worker, this, 0, nullptr);
        if (!worker)
        {
            Release();
            return HRESULT_FROM_WIN32(GetLastError());
        }
        CloseHandle(worker);
        return S_OK;
    }

    void EnumerateModules()
    {
        ComPtr<ICorProfilerModuleEnum> modules;
        if (SUCCEEDED(info->EnumModules(&modules)))
        {
            ModuleID module = 0;
            ULONG fetched = 0;
            while (modules->Next(1, &module, &fetched) == S_OK)
                SelectMethods(module);
        }
    }

    HRESULT STDMETHODCALLTYPE ModuleLoadFinished(ModuleID module, HRESULT status) override
    {
        if (SUCCEEDED(status)) SelectMethods(module);
        return S_OK;
    }

    HRESULT STDMETHODCALLTYPE ModuleUnloadStarted(ModuleID module) override
    {
        std::lock_guard lock(methodGate);
        for (auto& method : methods)
        {
            if (method.module != module) continue;
            Deactivate(method.counter);
            method = {};
        }
        return S_OK;
    }

    HRESULT STDMETHODCALLTYPE Shutdown() override { stopping = true; return S_OK; }
    HRESULT STDMETHODCALLTYPE ProfilerDetachSucceeded() override { return S_OK; }
    HRESULT STDMETHODCALLTYPE GetReJITParameters(ModuleID module, mdMethodDef token, ICorProfilerFunctionControl* control) override
    {
        Counter* counter = nullptr;
        {
            std::lock_guard lock(methodGate);
            auto method = Find(module, token);
            if (stopping || !method || !method->requested || method->failed) return S_OK;
            if (!method->counter)
            {
                const auto slot = nextCounter.fetch_add(1, std::memory_order_relaxed);
                if (slot >= counters.size())
                {
                    method->failed = true;
                    return S_OK;
                }
                method->counter = &counters[slot];
            }
            counter = method->counter;
        }
        const auto result = Rewrite(module, token, control, counter);
        std::lock_guard lock(methodGate);
        if (auto method = Find(module, token); method && method->counter == counter)
        {
            method->rewritten = SUCCEEDED(result);
            method->failed = FAILED(result);
        }
        return S_OK;
    }

    HRESULT STDMETHODCALLTYPE ReJITCompilationFinished(FunctionID function, ReJITID, HRESULT status, BOOL) override
    {
        ModuleID module = 0;
        mdToken token = 0;
        if (FAILED(info->GetFunctionInfo(function, nullptr, &module, &token))) return S_OK;
        std::lock_guard lock(methodGate);
        if (auto method = Find(module, token); method && method->rewritten)
        {
            method->failed |= FAILED(status);
            if (!method->failed && !stopping)
            {
                method->function = function;
                method->counter->active.store(true, std::memory_order_relaxed);
            }
            else Deactivate(method->counter);
        }
        return S_OK;
    }

    HRESULT STDMETHODCALLTYPE ReJITError(ModuleID module, mdMethodDef token, FunctionID, HRESULT) override
    {
        std::lock_guard lock(methodGate);
        if (auto method = Find(module, token))
        {
            method->failed = true;
            Deactivate(method->counter);
        }
        return S_OK;
    }

    HRESULT STDMETHODCALLTYPE JITInlining(FunctionID, FunctionID, BOOL*) override { return S_OK; }

private:
    ~Profiler()
    {
        if (checkpoint) UnmapViewOfFile(checkpoint);
        if (mapping) CloseHandle(mapping);
        if (collector) CloseHandle(collector);
    }

    static DWORD WINAPI Worker(void* context)
    {
        const auto self = static_cast<Profiler*>(context);
        self->Run();
        self->Release();
        return 0;
    }

    void Run()
    {
        if (FAILED(info->InitializeCurrentThread()))
        {
            InterlockedExchange(&checkpoint->status, -1);
            info->RequestProfilerDetach(1000);
            return;
        }
        const auto deadline = GetTickCount64() + scope.durationSeconds * 1000ULL;
        EnumerateModules();
        InterlockedExchange(&checkpoint->status, 1);
        PublishCheckpoint();
        while (!stopping && !InterlockedCompareExchange(&checkpoint->stop, 0, 0) &&
            (!scoped || GetTickCount64() < deadline) &&
            WaitForSingleObject(collector, 100) == WAIT_TIMEOUT)
        {
            if (scoped && GetTickCount64() >= deadline) break;
            RequestInstrumentation();
            PublishCheckpoint();
        }
        stopping = true;
        Revert();
        const auto detached = info->RequestProfilerDetach(1000);
        InterlockedExchange(&checkpoint->status, SUCCEEDED(detached) ? 2 : 3);
    }

    Method* Find(ModuleID module, mdMethodDef token)
    {
        const auto method = std::ranges::find_if(methods, [&](const Method& entry)
            { return entry.module == module && entry.token == token; });
        return method == methods.end() ? nullptr : &*method;
    }

    static void Deactivate(Counter* counter)
    {
        if (counter) counter->active.store(false, std::memory_order_relaxed);
    }

    HRESULT Rewrite(ModuleID module, mdMethodDef token, ICorProfilerFunctionControl* control, Counter* counter)
    {
        LPCBYTE original = nullptr;
        ULONG originalSize = 0, header = 0, code = 0;
        if (FAILED(info->GetILFunctionBody(module, token, &original, &originalSize)) ||
            !GetBodyLayout(original, originalSize, header, code))
            return E_INVALIDARG;

        ComPtr<IMetaDataEmit> emit;
        auto status = info->GetModuleMetaData(module, ofWrite, IID_IMetaDataEmit,
            reinterpret_cast<IUnknown**>(emit.GetAddressOf()));
        if (FAILED(status)) return status;
        const BYTE signature[] = { IMAGE_CEE_CS_CALLCONV_C, 1, ELEMENT_TYPE_VOID, ELEMENT_TYPE_I };
        mdSignature callSignature = 0;
        status = emit->GetTokenFromSig(signature, sizeof(signature), &callSignature);
        if (FAILED(status)) return status;
        status = info->ApplyMetaData(module);
        if (FAILED(status)) return status;

        constexpr ULONG PrefixSize = 25;
        constexpr ULONG FatHeaderSize = 12;
        std::vector<BYTE> body;
        try { body.resize(FatHeaderSize + PrefixSize + code); }
        catch (const std::bad_alloc&) { return E_OUTOFMEMORY; }
        if (header == FatHeaderSize) std::memcpy(body.data(), original, FatHeaderSize);
        else
        {
            Write<std::uint16_t>(body.data(), 0x3003);
            Write<std::uint16_t>(body.data() + 2, 8);
        }
        Write<std::uint16_t>(body.data() + 2, std::max<std::uint16_t>(Read<std::uint16_t>(body.data() + 2), 2));
        Write<ULONG>(body.data() + 4, PrefixSize + code);

        auto prefix = body.data() + FatHeaderSize;
        prefix[0] = 0x21; // ldc.i8 counter
        Write(prefix + 1, reinterpret_cast<std::uintptr_t>(counter));
        prefix[9] = 0xd3; // conv.i
        prefix[10] = 0x21; // ldc.i8 CountEntry
        Write(prefix + 11, reinterpret_cast<std::uintptr_t>(&CountEntry));
        prefix[19] = 0xd3; // conv.i
        prefix[20] = 0x29; // calli
        Write(prefix + 21, callSignature);
        std::memcpy(prefix + PrefixSize, original + header, code);
        return control->SetILFunctionBody(static_cast<ULONG>(body.size()), body.data());
    }

    void RequestInstrumentation()
    {
        for (const auto noInlining : {true, false})
        {
            std::array<ModuleID, MaxMethods> modules{};
            std::array<mdMethodDef, MaxMethods> tokens{};
            ULONG count = 0;
            {
                std::lock_guard lock(methodGate);
                for (auto& method : methods)
                {
                    if (!method.eligible || method.requested || method.noInlining != noInlining) continue;
                    method.requested = true;
                    modules[count] = method.module;
                    tokens[count++] = method.token;
                }
            }
            if (!count) continue;
            const auto result = scoped || noInlining ? info->RequestReJIT(count, modules.data(), tokens.data())
                : info->RequestReJITWithInliners(BlockInlining, count, modules.data(), tokens.data());
            if (FAILED(result))
                for (ULONG i = 0; i < count; ++i) ReJITError(modules[i], tokens[i], 0, result);
        }
    }

    void PublishCheckpoint()
    {
        std::lock_guard lock(methodGate);
        const CounterBoundary boundary;
        InterlockedIncrement64(&checkpoint->revision);
        checkpoint->timestampMs = UnixTimeMilliseconds();
        std::uint32_t count = 0;
        CallProfileCoverage coverage{};
        coverage.limitReached = limitReached;
        for (const auto& method : methods)
        {
            if (!method.module) continue;
            if (method.eligible) ++coverage.eligible;
            if (!method.eligible || method.failed)
            {
                ++coverage.skipped;
                continue;
            }
            if (!method.function || !method.counter->active.load(std::memory_order_relaxed))
            {
                ++coverage.pending;
                continue;
            }
            if (method.noInlining) ++coverage.instrumented;
            else ++coverage.partial;
            auto& entry = checkpoint->entries[count++];
            entry.methodId = method.function;
            entry.moduleId = method.module;
            entry.moduleVersion = method.moduleVersion;
            entry.count = boundary.Count(method.counter);
            // Previously active inliners can execute old native code after ReJIT.
            entry.complete = method.noInlining ? 1 : 0;
            std::copy_n(method.moduleName, NameLength, entry.moduleName);
            std::copy_n(method.methodName, NameLength, entry.methodName);
        }
        checkpoint->count = count;
        if (scoped) *reinterpret_cast<CallProfileCoverage*>(checkpoint + 1) = coverage;
        InterlockedIncrement64(&checkpoint->revision);
    }

    void Revert()
    {
        std::array<ModuleID, MaxMethods> modules{};
        std::array<mdMethodDef, MaxMethods> tokens{};
        std::array<HRESULT, MaxMethods> results{};
        ULONG count = 0;
        {
            std::lock_guard lock(methodGate);
            const CounterBoundary boundary;
            for (auto& method : methods)
            {
                Deactivate(method.counter);
                if (!method.module || !method.requested) continue;
                modules[count] = method.module;
                tokens[count++] = method.token;
            }
        }
        if (count) info->RequestRevert(count, modules.data(), tokens.data(), results.data());
    }

    bool MatchesType(IMetaDataImport* metadata, mdTypeDef type) const
    {
        std::wstring_view expected(scope.typeName);
        for (size_t depth = 0; depth < 64; ++depth)
        {
            wchar_t name[std::size(scope.typeName)]{};
            if (metadata->GetTypeDefProps(type, name, static_cast<ULONG>(std::size(name)),
                nullptr, nullptr, nullptr) != S_OK)
                return false;
            mdTypeDef enclosing = 0;
            if (metadata->GetNestedClassProps(type, &enclosing) != S_OK)
                return expected == name;
            const auto separator = expected.find_last_of(L'+');
            if (separator == std::wstring_view::npos || expected.substr(separator + 1) != name)
                return false;
            expected = expected.substr(0, separator);
            type = enclosing;
        }
        return false;
    }

    void SelectMethods(ModuleID module)
    {
        if (stopping) return;
        wchar_t path[MAX_PATH]{};
        DWORD flags = 0;
        if (info->GetModuleInfo2(module, nullptr, MAX_PATH, nullptr, path, nullptr, &flags) != S_OK ||
            !(flags & COR_PRF_MODULE_DISK) ||
            (flags & (COR_PRF_MODULE_DYNAMIC | COR_PRF_MODULE_COLLECTIBLE | COR_PRF_MODULE_RESOURCE)))
            return;

        const std::wstring_view name(path);
        const auto file = name.substr(name.find_last_of(L"\\/") + 1);
        if (file.empty() || (scoped && _wcsicmp(file.data(), scope.assemblyFile) != 0) ||
            name.find(L"\\dotnet\\shared\\") != std::wstring_view::npos ||
            file == L"netstandard.dll" || file == L"mscorlib.dll" ||
            file.starts_with(L"System.") || file.starts_with(L"Microsoft.AspNetCore.") ||
            file.starts_with(L"Microsoft.Extensions."))
            return;

        ComPtr<IMetaDataImport> metadata;
        if (FAILED(info->GetModuleMetaData(module, ofRead, IID_IMetaDataImport,
            reinterpret_cast<IUnknown**>(metadata.GetAddressOf()))))
            return;
        GUID moduleVersion{};
        if (FAILED(metadata->GetScopeProps(nullptr, 0, nullptr, &moduleVersion))) return;
        if (scoped && scope.moduleVersion != GUID{} && scope.moduleVersion != moduleVersion) return;
        ComPtr<IMetaDataImport2> extended;
        if (FAILED(metadata->QueryInterface(IID_IMetaDataImport2, reinterpret_cast<void**>(extended.GetAddressOf())))) return;

        HCORENUM types = nullptr;
        mdTypeDef type = 0;
        ULONG fetched = 0;
        while (metadata->EnumTypeDefs(&types, &type, 1, &fetched) == S_OK && fetched != 0)
        {
            if (scoped && scope.typeName[0] && !MatchesType(metadata.Get(), type)) continue;
            bool genericType = false;
            auto declaringType = type;
            for (size_t depth = 0; declaringType && depth < 64; ++depth)
            {
                HCORENUM parameters = nullptr;
                mdGenericParam parameter = 0;
                ULONG genericCount = 0;
                const auto enumerated = extended->EnumGenericParams(&parameters, declaringType, &parameter, 1, &genericCount);
                if (parameters) extended->CloseEnum(parameters);
                if (FAILED(enumerated) || genericCount)
                {
                    genericType = true;
                    break;
                }
                mdTypeDef enclosing = 0;
                declaringType = metadata->GetNestedClassProps(declaringType, &enclosing) == S_OK ? enclosing : 0;
            }
            HCORENUM definitions = nullptr;
            mdMethodDef token = 0;
            while (metadata->EnumMethods(&definitions, type, &token, 1, &fetched) == S_OK && fetched != 0)
            {
                if (scoped && scope.methodToken && token != scope.methodToken) continue;
                Method method{};
                DWORD attributes = 0, implementation = 0;
                ULONG rva = 0;
                PCCOR_SIGNATURE signature = nullptr;
                ULONG signatureSize = 0;
                const bool supported = !genericType && !declaringType && metadata->GetMethodProps(token, nullptr, method.methodName, NameLength, nullptr,
                    &attributes, &signature, &signatureSize, &rva, &implementation) == S_OK;

                LPCBYTE body = nullptr;
                ULONG bodySize = 0, header = 0, code = 0;
                method.eligible = supported && rva && !IsMdAbstract(attributes) && !IsMdPinvokeImpl(attributes) &&
                    IsMiIL(implementation) && IsMiManaged(implementation) && signatureSize &&
                    !(*signature & IMAGE_CEE_CS_CALLCONV_GENERIC) &&
                    SUCCEEDED(info->GetILFunctionBody(module, token, &body, &bodySize)) &&
                    GetBodyLayout(body, bodySize, header, code);
                if (!scoped && !method.eligible) continue;
                method.module = module;
                method.token = token;
                method.moduleVersion = moduleVersion;
                method.noInlining = IsMiNoInlining(implementation);
                const auto stem = file.substr(0, file.find_last_of(L'.'));
                std::copy_n(stem.begin(), std::min(stem.size(), NameLength - 1), method.moduleName);
                if (!RememberMethod(method)) break;
            }
            if (definitions) metadata->CloseEnum(definitions);
            if (fetched != 0) break;
        }
        if (types) metadata->CloseEnum(types);
    }

    bool RememberMethod(const Method& entry)
    {
        std::lock_guard lock(methodGate);
        if (stopping) return false;
        if (std::ranges::any_of(methods, [&](const Method& method)
            { return method.module == entry.module && method.token == entry.token; }))
            return true;
        const auto slot = std::ranges::find_if(methods, [](const Method& method) { return !method.module; });
        if (slot == methods.end())
        {
            limitReached = true;
            return false;
        }
        *slot = entry;
        return true;
    }

    std::atomic<ULONG> references{1};
    ComPtr<CoreClrProfilerInfo10> info;
    std::mutex methodGate;
    std::array<Method, MaxMethods> methods{};
    ScopedAttachRequest scope{};
    bool scoped = false;
    bool limitReached = false;
    std::atomic<bool> stopping{false};
    HANDLE collector = nullptr;
    HANDLE mapping = nullptr;
    Checkpoint* checkpoint = nullptr;
};

class Factory final : public IClassFactory
{
public:
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id, void** result) override
    {
        if (!result) return E_POINTER;
        *result = nullptr;
        if (id != __uuidof(IUnknown) && id != __uuidof(IClassFactory)) return E_NOINTERFACE;
        *result = static_cast<IClassFactory*>(this);
        AddRef();
        return S_OK;
    }

    ULONG STDMETHODCALLTYPE AddRef() override { return ++references; }

    ULONG STDMETHODCALLTYPE Release() override
    {
        const auto remaining = --references;
        if (!remaining) delete this;
        return remaining;
    }

    HRESULT STDMETHODCALLTYPE CreateInstance(IUnknown* outer, REFIID id, void** result) override
    {
        if (!result) return E_POINTER;
        *result = nullptr;
        if (outer) return CLASS_E_NOAGGREGATION;
        const auto profiler = new (std::nothrow) Profiler;
        if (!profiler) return E_OUTOFMEMORY;
        const auto status = profiler->QueryInterface(id, result);
        profiler->Release();
        return status;
    }

    HRESULT STDMETHODCALLTYPE LockServer(BOOL) override { return S_OK; }

private:
    std::atomic<ULONG> references{1};
};
}

STDAPI DllGetClassObject(REFCLSID id, REFIID interfaceId, void** result)
{
    if (!result) return E_POINTER;
    *result = nullptr;
    if (id != ProfilerClassId) return CLASS_E_CLASSNOTAVAILABLE;
    const auto factory = new (std::nothrow) Factory;
    if (!factory) return E_OUTOFMEMORY;
    const auto status = factory->QueryInterface(interfaceId, result);
    factory->Release();
    return status;
}
