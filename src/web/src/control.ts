import { number, t } from "./language";

type CallCoverage = { eligible: number; instrumented: number; partial: number; skipped: number; pending: number;
  limitReached: boolean; stopped: boolean };
type CallScope = { assemblyFile: string; typeName?: string; moduleVersion?: string; methodToken?: number; durationSeconds: number };
export type ControlStatus = { state: string; reason?: string | null; pid?: number; callsReason?: string | null;
  callCoverage?: CallCoverage | null };
type Target = { pid: number; name: string; startedUtc: string };

export function connectControls(onStatus: (status: ControlStatus) => void,
  onAttach: (pid: number) => void, onAttachFailure: () => void) {
  const picker = document.querySelector<HTMLSelectElement>("#process")!;
  const pid = document.querySelector<HTMLInputElement>("#pid")!;
  const profileCalls = document.querySelector<HTMLInputElement>("#profile-calls")!;
  const scope = document.querySelector<HTMLFieldSetElement>("#call-scope")!;
  const assembly = document.querySelector<HTMLInputElement>("#call-assembly")!;
  const type = document.querySelector<HTMLInputElement>("#call-type")!;
  const mvid = document.querySelector<HTMLInputElement>("#call-mvid")!;
  const token = document.querySelector<HTMLInputElement>("#call-token")!;
  const duration = document.querySelector<HTMLInputElement>("#call-duration")!;
  const coverageOutput = document.querySelector<HTMLOutputElement>("#call-coverage")!;
  const mode = document.querySelector<HTMLSelectElement>("#diagnostic-mode")!;
  const form = document.querySelector<HTMLFormElement>("#attach-form")!;
  const attach = document.querySelector<HTMLButtonElement>("#attach")!;
  const detach = document.querySelector<HTMLButtonElement>("#detach")!;
  const refresh = document.querySelector<HTMLButtonElement>("#refresh-processes")!;
  const message = document.querySelector<HTMLElement>("#control-message")!;
  let targets: Target[] = [];
  let csrf = "";
  let active = false;
  let external = false;
  let pending = false;
  let listing = false;
  let previousStatus = "";
  let messageText = "";
  let processesLoaded = false;
  let revision = 0;
  let profilerAvailable = false;
  let firstPartyAvailable = true;
  let coverage: CallCoverage | null = null;

  function showCoverage(value: CallCoverage | null) {
    coverage = value;
    coverageOutput.hidden = !value;
    const text = value ? [
      value.stopped ? t("Call profiling stopped.") : "",
      `${t("Eligible")} ${number(value.eligible)}`,
      `${t("Instrumented")} ${number(value.instrumented)}`,
      `${t("Partial")} ${number(value.partial)}`,
      `${t("Skipped")} ${number(value.skipped)}`,
      `${t("Pending")} ${number(value.pending)}`,
      value.limitReached ? t("512-method limit reached.") : ""
    ].filter(Boolean).join(" · ") : "";
    if (coverageOutput.textContent !== text) coverageOutput.textContent = text;
  }

  function showMessage(text: string) {
    messageText = text;
    message.textContent = t(text);
  }

  function showTargets() {
    picker.options[0].text = t(!processesLoaded ? "Loading processes" :
      targets.length ? "Choose .NET 10 process" : "No supported processes found");
  }

  async function readControl() {
    const requestedAt = revision;
    try {
      const result = await fetch("/api/view/v1/control", { cache: "no-store" });
      if (!result.ok) throw new Error("Local process controls are unavailable.");
      const info = await result.json() as { csrf: string; status: ControlStatus; profilerAvailable?: boolean;
        firstPartyAvailable?: boolean };
      if (requestedAt !== revision) return;
      csrf = info.csrf;
      profilerAvailable = info.profilerAvailable === true;
      firstPartyAvailable = info.firstPartyAvailable !== false;
      active = ["connecting", "connected", "detaching"].includes(info.status.state);
      onStatus(info.status);
      const reason = info.status.reason ?? info.status.callsReason ??
        (firstPartyAvailable ? "" : "Use a local connector to start Linux collection.");
      const signature = `${info.status.state}:${reason}`;
      if (signature !== previousStatus) showMessage(reason);
      previousStatus = signature;
      showCoverage(info.status.callCoverage ?? null);
      updateButtons();
    } catch {
      if (requestedAt !== revision) return;
      showMessage("Local process controls are unavailable.");
      onAttachFailure();
    }
  }

  async function discover() {
    if (listing) return;
    listing = true;
    updateButtons();
    try {
      if (!csrf) await readControl();
      if (!firstPartyAvailable) return;
      const result = await fetch("/api/view/v1/processes", { cache: "no-store" });
      if (!result.ok) throw new Error("The process list is unavailable. You can still try a PID.");
      targets = await result.json() as Target[];
      processesLoaded = true;
      const previous = picker.value;
      picker.replaceChildren(new Option("", ""),
        ...targets.map(target => new Option(`${target.name} (PID ${target.pid})`, String(target.pid))));
      showTargets();
      if (targets.some(target => String(target.pid) === previous)) picker.value = previous;
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "Could not list processes.");
    } finally {
      listing = false;
      updateButtons();
    }
  }

  async function mutate(action: "attach" | "detach",
    body: { pid?: number; startedUtc?: string; profileCalls?: boolean; cpuOnly?: boolean; callScope?: CallScope }) {
    if (pending) return;
    pending = true;
    revision++;
    if (action === "attach" && body.pid !== undefined) onAttach(body.pid);
    updateButtons();
    try {
      const result = await fetch(`/api/view/v1/${action}`, {
        method: "POST", headers: { "Content-Type": "application/json", "X-CodeOrganism-CSRF": csrf },
        body: JSON.stringify(body)
      });
      if (!result.ok) {
        const failure = await result.json().catch(() => null) as { message?: string } | null;
        throw new Error(failure?.message || "The operation was rejected by the local host.");
      }
      await readControl();
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "Control request failed.");
      onAttachFailure();
    } finally {
      pending = false;
      updateButtons();
    }
  }

  function updateButtons() {
    attach.disabled = !firstPartyAvailable || active || external || pending || !csrf ||
      !(Number(picker.value) > 0 || Number(pid.value) > 0);
    detach.disabled = pending || !csrf || !(active || external);
    refresh.disabled = !firstPartyAvailable || pending || listing;
    refresh.setAttribute("aria-busy", String(listing));
    picker.disabled = pid.disabled = !firstPartyAvailable;
    mode.disabled = !firstPartyAvailable || active || external || pending;
    profileCalls.disabled = mode.disabled || mode.value === "cpu" || !profilerAvailable;
    scope.hidden = !profileCalls.checked || mode.value === "cpu" || !profilerAvailable;
    scope.disabled = scope.hidden || mode.disabled;
    assembly.required = !scope.hidden;
    profileCalls.closest("label")!.title = mode.value === "cpu" ? t("Enable allocations to profile method calls.")
      : profilerAvailable ? t("Call profiling rewrites eligible methods and adds overhead.")
      : t("Call profiling requires a bundle containing the native profiler.");
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    if (attach.disabled) return;
    const target = targets.find(item => item.pid === Number(picker.value));
    const requested = Number(pid.value);
    let options: { cpuOnly?: boolean; profileCalls?: boolean; callScope?: CallScope } = {};
    if (mode.value === "cpu") options = { cpuOnly: true };
    else if (!scope.hidden) {
      const assemblyFile = assembly.value.trim();
      const moduleVersion = mvid.value.trim() || undefined;
      const overload = token.value.trim();
      const guid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
      if (!/^[^<>:"/\\|?*]+\.dll$/i.test(assemblyFile) ||
        (moduleVersion && !guid.test(moduleVersion)) ||
        (overload && (!moduleVersion || !/^0x06[0-9a-f]{6}$/i.test(overload)))) {
        showMessage("Choose a DLL and, for an overload, a module ID and method token.");
        return;
      }
      options = { profileCalls: true, callScope: {
        assemblyFile, typeName: type.value.trim() || undefined, moduleVersion,
        methodToken: overload ? Number(overload) : undefined, durationSeconds: duration.valueAsNumber
      } };
    }
    if (Number.isSafeInteger(requested) && requested > 0) void mutate("attach", { pid: requested, ...options });
    else if (target) void mutate("attach", { pid: target.pid, startedUtc: target.startedUtc, ...options });
  });
  detach.addEventListener("click", () => { void mutate("detach", {}); });
  refresh.addEventListener("click", () => { void discover(); });
  picker.addEventListener("change", () => { if (picker.value) pid.value = ""; updateButtons(); });
  mode.addEventListener("change", () => updateButtons());
  profileCalls.addEventListener("change", () => updateButtons());
  pid.addEventListener("input", () => { if (pid.value) picker.value = ""; updateButtons(); });
  void discover();
  window.setInterval(() => { if (!pending) void readControl(); }, 1_000);

  return {
    localize() {
      showTargets();
      showMessage(messageText);
      showCoverage(coverage);
      updateButtons();
    },
    externalLive(value: boolean) {
      external = value;
      updateButtons();
    }
  };
}
