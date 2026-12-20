import { BinaryReader, BinaryWriter, WireType } from "@bufbuild/protobuf/wire";
import type { Snapshot, StackProfile } from "./graph/layout";
import { importedSnapshot, maxProfileBytes, profileForExport, ProfilePaths, profileUnits, requireProfile,
  type ProfileFrame, type ProfileSelection, type ProfileUnit } from "./imported-profile";

// Field numbers follow perftools.profiles.Profile. Keep 64-bit IDs distinct until they become frame indices.
// https://github.com/google/pprof/blob/main/proto/profile.proto
class Message {
  private fields = new Map<number, (Uint8Array | bigint)[]>();

  constructor(bytes: Uint8Array, limit = 512) {
    const input = new BinaryReader(bytes);
    while (input.pos < input.len) {
      requireProfile(--limit >= 0);
      const [field, wire] = input.tag();
      if (wire !== WireType.LengthDelimited && wire !== WireType.Varint) {
        input.skip(wire, field, 0);
        continue;
      }
      const list = this.fields.get(field) ?? [];
      list.push(wire === WireType.LengthDelimited ? input.bytes() : BigInt(input.uint64()));
      this.fields.set(field, list);
    }
  }

  id(field: number) {
    const values = this.fields.get(field);
    if (!values) return 0n;
    requireProfile(values.length === 1 && typeof values[0] === "bigint");
    return values[0];
  }

  bytes(field: number, limit: number) {
    const values = this.fields.get(field) ?? [];
    requireProfile(values.length <= limit && values.every(v => v instanceof Uint8Array));
    return values;
  }

  repeated(field: number, limit: number) {
    const entries: bigint[] = [];
    for (const value of this.fields.get(field) ?? []) {
      if (typeof value === "bigint") entries.push(value);
      else {
        const packed = new BinaryReader(value);
        while (packed.pos < packed.len) {
          requireProfile(entries.length < limit);
          entries.push(BigInt(packed.uint64()));
        }
      }
      requireProfile(entries.length <= limit);
    }
    return entries;
  }

  table(field: number) {
    const records = new Map<bigint, Message>();
    for (const bytes of this.bytes(field, 16_384)) {
      const record = new Message(bytes), id = record.id(1);
      requireProfile(id > 0n && !records.has(id));
      records.set(id, record);
    }
    return records;
  }
}

async function readBytes(file: File) {
  requireProfile(file.size > 0 && file.size <= maxProfileBytes);
  const header = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (header[0] !== 0x1f || header[1] !== 0x8b) return new Uint8Array(await file.arrayBuffer());
  const stream = file.stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const buffer = new Uint8Array(maxProfileBytes);
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await stream.read();
      if (done) return buffer.subarray(0, offset);
      requireProfile(value.length <= buffer.length - offset);
      buffer.set(value, offset);
      offset += value.length;
    }
  } finally { await stream.cancel(); }
}

export async function readPprof(file: File): Promise<ProfileSelection> {
  const profile = new Message(await readBytes(file), 100_000);
  const utf8 = new TextDecoder("utf-8", { fatal: true });
  const strings = profile.bytes(6, 32_768).map(bytes => utf8.decode(bytes));
  requireProfile(strings[0] === "");
  const stringAt = (i: bigint) => {
    requireProfile(i < strings.length);
    return strings[Number(i)];
  };
  const types = profile.bytes(1, 32).map(bytes => {
    const entry = new Message(bytes);
    const name = stringAt(entry.id(1)), unit = stringAt(entry.id(2));
    requireProfile(name && name.length <= 128 && unit.length <= 64);
    return { name, unit };
  });
  const samples = profile.bytes(2, 50_000);
  requireProfile(types.length > 0 && samples.length > 0);
  const preferred = stringAt(profile.id(14));
  const comments = profile.repeated(13, 128).map(stringAt);
  const dropped = comments.find(value => value.startsWith(droppedPrefix))?.slice(droppedPrefix.length);
  const droppedSamples = Number(dropped ?? 0);
  requireProfile(dropped === undefined || /^\d+$/.test(dropped) && Number.isSafeInteger(droppedSamples));
  const partial = comments.includes(partialNotice) || droppedSamples > 0;
  const preferredIndex = types.findIndex(type => type.name === preferred);
  const mapping = profile.table(3), locations = profile.table(4), functions = profile.table(5);
  return {
    names: types.map(type => `${type.name} · ${type.unit}`),
    active: preferredIndex < 0 ? types.length - 1 : preferredIndex,
    open(index) {
      const type = types[index];
      const unit = (type.unit === "count" ? "none" : type.unit) as ProfileUnit;
      requireProfile(profileUnits.includes(unit));
      const frames: ProfileFrame[] = [];
      const unresolved = new Set<number>();
      const paths = new ProfilePaths();
      const frameByLine = new Map<string, number>();
      const resolved = new Map<bigint, number[]>();

      function resolve(id: bigint) {
        const cached = resolved.get(id);
        if (cached) return cached;
        const location = locations.get(id);
        requireProfile(location && (!location.id(2) || mapping.has(location.id(2))));
        const lines = location.bytes(4, 128);
        // A location lists the innermost inlined function first. Preserve any unresolved boundary.
        const ids = (lines.length ? lines : [new Uint8Array()]).map(bytes => {
          const line = new Message(bytes), fn = functions.get(line.id(1));
          requireProfile(!line.id(1) || fn);
          const key = fn ? `${location.id(2)}/${fn.id(1)}/${line.id(2)}/${line.id(3)}` : "?";
          const known = frameByLine.get(key);
          if (known !== undefined) return known;
          const frame = frames.length;
          requireProfile(frame < 4_096);
          const name = fn && (stringAt(fn.id(2)) || stringAt(fn.id(3)));
          const file = fn && stringAt(fn.id(4));
          const row = Number(line.id(2)), col = Number(line.id(3));
          requireProfile((!name || name.length <= 1_024) && (!file || file.length <= 2_048) &&
            Number.isSafeInteger(row) && Number.isSafeInteger(col));
          if (!name) unresolved.add(frame);
          frames.push({ name: name || "[unresolved frame]", file: file || undefined, line: row || undefined, col: col || undefined });
          frameByLine.set(key, frame);
          return frame;
        });
        resolved.set(id, ids);
        return ids;
      }

      let references = 0;
      for (const bytes of samples) {
        const sample = new Message(bytes);
        const weights = sample.repeated(2, types.length), ids = sample.repeated(1, 128);
        requireProfile(weights.length === types.length && ids.length > 0);
        const weight = Number(BigInt.asIntN(64, weights[index]));
        requireProfile(Number.isSafeInteger(weight) && weight >= 0);
        const path: number[] = [];
        for (const id of ids) {
          path.push(...resolve(id));
          requireProfile(path.length <= 128);
        }
        references += path.length;
        requireProfile(references <= 1_000_000);
        if (weight > 0) paths.add(path.reverse(), weight);
      }
      return importedSnapshot(file.name, { format: "pprof", unit, startValue: 0, frames, metric: type.name },
        unresolved, paths.stacks, partial, droppedSamples);
    }
  };
}

const partialNotice = "CodeOrganism partial stack coverage";
const droppedPrefix = "CodeOrganism dropped stack samples ";
const scale = { seconds: 1e9, milliseconds: 1e6, microseconds: 1e3, nanoseconds: 1, bytes: 1, none: 1 };

export function pprofWeights(profile: StackProfile) {
  const factor = scale[profile.origin?.unit ?? "none"];
  const weights = profile.stacks.map(path => Math.round(path.samples * factor));
  if (weights.some(value => value < 1) || !Number.isSafeInteger(weights.reduce((sum, weight) => sum + weight, 0)))
    return undefined;
  return weights;
}

export async function exportPprof(snapshot: Snapshot): Promise<Blob> {
  requireProfile(snapshot.stackProfile?.stacks.length);
  const profile = profileForExport(snapshot.stackProfile);
  const weights = pprofWeights(profile);
  requireProfile(weights);
  const inputUnit = profile.origin?.unit ?? "none";
  const unit = inputUnit === "none" ? "count" : inputUnit === "bytes" ? inputUnit : "nanoseconds";
  const metric = profile.origin?.metric ?? (unit === "count" ? "samples" : unit === "bytes" ? "space" : "time");
  const strings = new Map([["", 0]]);
  function intern(value: string) {
    if (!strings.has(value)) strings.set(value, strings.size);
    return strings.get(value)!;
  }
  const writer = new BinaryWriter();
  const message = (field: number) => writer.tag(field, WireType.LengthDelimited).fork();
  const field = (key: number, value: number) => writer.tag(key, WireType.Varint).uint64(value);
  message(1);
  field(1, intern(metric));
  field(2, intern(unit));
  writer.join();
  const nodes = new Map(snapshot.nodes.map(node => [node.id, node]));
  for (const [i, id] of profile.frameIds.entries()) {
    const node = id !== null && nodes.get(id);
    const location = i + 1;
    const frame = profile.origin?.frames[i];
    message(4);
    field(1, location);
    if (node) {
      message(4);
      field(1, location);
      if (frame?.line) field(2, frame.line);
      if (frame?.col) field(3, frame.col);
      writer.join();
    }
    writer.join();
    if (!node) continue;
    message(5);
    field(1, location);
    field(2, intern(frame?.name || [node.typeName, node.label].filter(Boolean).join(".")));
    if (frame?.file) field(4, intern(frame.file));
    writer.join();
  }
  for (const [i, path] of profile.stacks.entries()) {
    message(2);
    message(1);
    for (let j = path.frames.length - 1; j >= 0; j--) writer.uint64(path.frames[j] + 1);
    writer.join();
    field(2, weights[i]);
    writer.join();
  }
  if (profile.incomplete || profile.droppedSamples) field(13, intern(partialNotice));
  if (profile.droppedSamples) field(13, intern(droppedPrefix + profile.droppedSamples));
  for (const value of strings.keys()) writer.tag(6, WireType.LengthDelimited).string(value);
  const raw = writer.finish();
  requireProfile(raw.length <= maxProfileBytes);
  const compressed = new Blob([raw]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(compressed, { headers: { "Content-Type": "application/gzip" } }).blob();
}
