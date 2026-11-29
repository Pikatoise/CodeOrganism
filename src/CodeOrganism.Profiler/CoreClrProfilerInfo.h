#pragma once

// ABI additions absent from the .NET Framework 4.8 SDK's corprof.h.
// Signatures and vtable order follow dotnet/runtime v10.0.0, src/coreclr/inc/corprof.idl.
struct CoreClrProfilerInfo9 : ICorProfilerInfo8
{
    virtual HRESULT STDMETHODCALLTYPE GetNativeCodeStartAddresses(FunctionID, ReJITID, ULONG32, ULONG32*, UINT_PTR[]) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetILToNativeMapping3(UINT_PTR, ULONG32, ULONG32*, COR_DEBUG_IL_TO_NATIVE_MAP[]) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetCodeInfo4(UINT_PTR, ULONG32, ULONG32*, COR_PRF_CODE_INFO[]) = 0;
};

struct __declspec(uuid("2F1B5152-C869-40C9-AA5F-3ABE026BD720")) CoreClrProfilerInfo10 : CoreClrProfilerInfo9
{
    using ObjectReferenceCallback = BOOL STDMETHODCALLTYPE(ObjectID, ObjectID*, void*);
    virtual HRESULT STDMETHODCALLTYPE EnumerateObjectReferences(ObjectID, ObjectReferenceCallback*, void*) = 0;
    virtual HRESULT STDMETHODCALLTYPE IsFrozenObject(ObjectID, BOOL*) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetLOHObjectSizeThreshold(DWORD*) = 0;
    virtual HRESULT STDMETHODCALLTYPE RequestReJITWithInliners(DWORD, ULONG, ModuleID[], mdMethodDef[]) = 0;
};
