#pragma once

// Binary layout shared with the local connector. The mapping name includes a per-attach nonce.
constexpr size_t MaxMethods = 512;
constexpr size_t NameLength = 96;

struct AttachRequest
{
    std::uint32_t version;
    std::uint32_t pid;
    std::uint64_t creationTime;
    std::uint32_t collectorPid;
    std::uint32_t reserved;
    GUID nonce;
};

struct ScopedAttachRequest
{
    AttachRequest target;
    std::uint32_t durationSeconds;
    std::uint32_t methodToken;
    GUID moduleVersion;
    wchar_t assemblyFile[260];
    wchar_t typeName[512];
};

struct CheckpointEntry
{
    std::uint64_t methodId;
    std::uint64_t moduleId;
    GUID moduleVersion;
    std::uint64_t count;
    std::uint32_t complete;
    wchar_t moduleName[NameLength];
    wchar_t methodName[NameLength];
};

struct Checkpoint
{
    volatile LONG64 revision;
    std::int64_t timestampMs;
    volatile LONG stop;
    volatile LONG status;
    std::uint32_t count;
    std::uint32_t reserved;
    CheckpointEntry entries[MaxMethods];
};

struct CallProfileCoverage
{
    std::uint32_t eligible;
    std::uint32_t instrumented;
    std::uint32_t partial;
    std::uint32_t skipped;
    std::uint32_t pending;
    std::uint32_t limitReached;
};

static_assert(sizeof(AttachRequest) == 40);
static_assert(sizeof(ScopedAttachRequest) == 1608);
static_assert(sizeof(CheckpointEntry) == 432);
static_assert(offsetof(Checkpoint, entries) == 32);
static_assert(sizeof(CallProfileCoverage) == 24);
