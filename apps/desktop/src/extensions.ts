import { ExtensionCommandSchema, InvalidExtensionEffect, UnsupportedExtensionAccess, type ExtensionReply } from "@arke-studio/contracts";
import { matchesRelease, type ExtensionDirectory, type ExtensionRegistry } from "@arke-studio/coordinator";

interface ExtensionDialogs {
  directory?: ExtensionDirectory;
  toolAccess?(command: import("@arke-studio/contracts").ToolAccessCommand): Promise<ExtensionReply>;
  format?(command: import("@arke-studio/contracts").FormatCommand): Promise<ExtensionReply>;
  report?(command: Extract<import("@arke-studio/contracts").ExtensionCommand, { kind: "run-report" | "cancel-report" }>): Promise<ExtensionReply>;
  readToken?(): string;
  writing?(command: import("@arke-studio/contracts").WritingCommand): Promise<ExtensionReply>;
  listening?(command: import("@arke-studio/contracts").ListeningCommand): Promise<ExtensionReply>;
  sheets?(command: import("@arke-studio/contracts").ExtensionSheetCommand): Promise<ExtensionReply>;
  starter?(command: import("@arke-studio/contracts").StarterCommand): Promise<ExtensionReply>;
  dependencies?(worldId: string): Promise<import("@arke-studio/contracts").WorldDependency[]>;
  pick(): Promise<string | undefined>;
  confirm(action: string, message: string, detail: string): Promise<boolean>;
  ready(): boolean;
}

// SPEC-068 R-7. Only the trusted file picker supplies paths. Downloads stay in memory. Neither the source
// nor an approval token is sent to the renderer or the remote command channel.
export async function manageExtensions(registry: ExtensionRegistry, input: unknown, dialogs: ExtensionDialogs): Promise<ExtensionReply> {
  const parsed = ExtensionCommandSchema.safeParse(input);
  if (!parsed.success || !dialogs.ready() || (parsed.data.kind !== "world-dependencies" && registry.snapshot().status !== "ready")) {
    return { status: "failed", reason: "Open Extensions in a ready Studio desktop session." };
  }
  const command = parsed.data;
  if (command.kind === "writing-bridge") {
    return await dialogs.writing?.(command).catch(() => undefined)
      ?? { status: "failed", reason: "Check the local writing runtime and pair again." };
  }
  if (command.kind === "tool-access") {
    const failure = { status: "failed", reason: "Check the open world and pairing, then reopen access." } as const;
    return await dialogs.toolAccess?.(command).catch(() => failure) ?? failure;
  }
  if (command.kind === "preview-format" || command.kind === "accept-format" ||
      command.kind === "cancel-format" || command.kind === "format-progress") {
    return await dialogs.format?.(command) ?? { status: "failed", reason: "Open a writable world in Studio." };
  }
  if (command.kind === "run-report" || command.kind === "cancel-report") {
    return await dialogs.report?.(command) ?? { status: "failed", reason: "Selection reports need the Windows desktop app." };
  }
  if (command.kind === "world-dependencies") {
    const records = await dialogs.dependencies?.(command.worldId).catch(() => undefined);
    return records && dialogs.ready() ? { status: "dependencies", records }
      : { status: "failed", reason: "Could not read this world’s extension data. Check the file and reopen the world." };
  }
  const cancelled = { status: "cancelled" } as const;
  let selecting = false;
  try {
    if (command.kind === "directory") {
      return await dialogs.directory?.browse(command.refresh) ?? { status: "directory", state: "unconfigured" };
    }
    if (command.kind === "image-service") {
      const { model, revision, action } = command;
      const source = registry.serviceSource(model, revision);
      if (!source || !registry.services) return { status: "failed", reason: "Enable the pack and reopen Extensions on your PC." };
      const connecting = action === "connect";
      const detail = source.packageId + "/" + source.provider.id + "\n\n" + (connecting
        ? "Send the bearer token currently on your clipboard to this address to check access? Only use a token issued for this service. After verification Studio will save it encrypted on this PC."
        : action === "check" ? "Send the saved token to this address to check image access. This generates no images."
        : "Delete this service’s saved token? Pending jobs may need it to retrieve results.");
      const label = connecting ? "Connect" : action === "check" ? "Check access" : "Forget token";
      if (!await dialogs.confirm(label, label + " · " + source.provider.origin, detail)) return cancelled;
      if (!dialogs.ready() || !registry.serviceSource(model, revision)) return cancelled;
      try {
        await registry.services.configure(source, action, connecting ? dialogs.readToken?.().trim() : undefined);
      } finally { await registry.refresh(); }
      return { status: "changed" };
    }
    if (command.kind === "listening-copy") {
      return await dialogs.listening?.(command).catch(() => undefined)
        ?? { status: "failed", reason: "Save the current chapter, enable the same workflow pack and check Activity before resuming." };
    }
    if (command.kind === "sheet-library" || command.kind === "stage-sheet") {
      return await dialogs.sheets?.(command).catch(() => undefined)
        ?? { status: "failed", reason: "Check the title, fields and links. Refresh if the pack or world changed." };
    }
    if (command.kind === "preview-starter" || command.kind === "stage-starter") {
      return await dialogs.starter?.(command).catch(() => undefined)
        ?? { status: "failed", reason: "Reopen the world and preview the starter again." };
    }
    if (command.kind === "preview-skill") {
      const { id, revision } = command;
      const read = await registry.readSkill(id, revision);
      if (!read || !("digest" in read) || !dialogs.ready()) {
        return { status: "failed", reason: "This skill is unavailable. Check Extensions and try again." };
      }
      return { status: "preview", selection: { id, revision, digest: read.digest },
        when: read.skill.when, version: read.skill.version, body: read.body };
    }
    if (command.kind === "install" || command.kind === "download-extension") {
      const staged = command.kind === "download-extension" ? await dialogs.directory?.stage(command) : undefined;
      const source = command.kind === "install" ? await dialogs.pick() : staged?.bytes;
      if (!source || !dialogs.ready()) return cancelled;
      selecting = true;
      const plan = await registry.store.preview(source);
      const { manifest, digest } = plan.pack;
      if (staged && (staged.item.sha256 !== digest || !matchesRelease(staged.item, manifest))) {
        return { status: "failed", reason: "The archive does not match the reviewed release." };
      }
      const action = plan.currentVersion ? "Update" : "Install";
      const detail = [
        manifest.id + (staged ? " · Reviewed release from @" + staged.item.publisher : " · Unverified publisher"),
        "Studio profile · no other packs required.",
        plan.currentVersion ? "Version " + plan.currentVersion + " → " + manifest.version : "Version " + manifest.version,
        "No additional permissions on install.",
        ...(manifest.contributes.writing ? ["Writing runtime · chapter review · separate pairing and approval"] : []),
        ...(manifest.contributes.workflows ?? []).map(item => "Chapter workflow · " + item.label + " · narration may cost money"),
        ...(manifest.contributes.sheets ?? []).map(item => "Custom sheet · " + item.label),
        ...(manifest.contributes.panels ?? []).map(item => "Chapter inspector · " + item.title + " · local display only"),
        ...(manifest.contributes.tools ?? []).map(item => "Read-only continuity check · " + item.id + " · off until granted"),
        ...(manifest.contributes.formats ?? []).map(item => "File format · " + item.title + " · " + item.target),
        ...(manifest.contributes.reports ?? []).map(item => "WebAssembly report · " + item.title + " · requires approval for each selection."),
        ...(manifest.contributes.providers ?? []).map(p => "Image service · " + p.origin +
          " · Unverified $" + p.pricing.microUsdPerImage / 1e6 + " per image. Connect separately in Extensions."),
        ...("starter" in manifest.contributes ? ["Starter sheets are copied only after you approve a proposal."] : []),
        ...(manifest.contributes.skills.length ? ["Review the guidance before sharing it with a model."] : []),
        ...(manifest.contributes.effects ?? []).map(effect => "Effect · " + effect.label + " (" + effect.base.id + ")"),
        ...(manifest.contributes.recipes ?? []).map(recipe => "Local SDXL recipe · " + recipe.displayName + " · requires existing weights"),
        ...(manifest.contributes.models ?? []).map(model => "Unverified fal model · " + model.vendorModel +
          " · $" + model.pricing.microUsdPerImage / 1e6 + " per image according to " + model.pricing.source +
          " (" + model.pricing.asOf + "). Check the provider's price before use. Paid requests use your existing fal key."),
        "",
        ...manifest.contributes.skills.map(skill => "• " + skill.title),
      ].join("\n");
      if (!dialogs.ready() || !await dialogs.confirm(action, action + " " + manifest.name + "?", detail)) return cancelled;
      if (!dialogs.ready()) return cancelled;
      selecting = false;
      const install = async () => {
        if (!dialogs.ready()) throw new Error("Session closed.");
        await registry.store.install(source, digest, plan.revision);
      };
      if (command.kind === "download-extension") await dialogs.directory!.whileCurrent(command, install);
      else await install();
    } else {
      const row = registry.snapshot().packages.find(pack => pack.id === command.id);
      if (!row || "problem" in row || row.revision !== command.revision) {
        return { status: "failed", reason: "The pack changed. Review the latest version." };
      }
      if (command.kind === "remove" && !await dialogs.confirm("Remove", "Remove " + row.name + "?",
        "This deletes the installed pack and its rollback copy. Your writing stays in your worlds.")) return cancelled;
      if (command.kind === "rollback" && (!row.previousVersion || !await dialogs.confirm("Roll back",
        "Roll back " + row.name + "?", "Version " + row.version + " → " + row.previousVersion))) return cancelled;
      if (!dialogs.ready()) return cancelled;
      await registry.store.change(command.id, command.revision, command.kind);
    }
    await registry.refresh();
    return { status: "changed" };
  } catch (error) {
    if (command.kind === "image-service") return { status: "failed", reason: "Could not update the connection. Check the service, token and secure storage, then try again." };
    if ((error as NodeJS.ErrnoException).code === "ENOSPC") return { status: "failed", reason: "Free some disk space and try again." };
    if (error instanceof UnsupportedExtensionAccess) return {
      status: "failed", reason: "Studio refused this file. Skill packs must request no permissions. Your installed packs are unchanged.",
    };
    if (error instanceof InvalidExtensionEffect) return { status: "failed", reason: error.message.slice(0, 300) };
    if (command.kind === "directory" || command.kind === "download-extension") return {
      status: "failed", reason: "Catalogue unavailable or changed. Check your connection and clock, then refresh. Local packs are unchanged.",
    };
    if (selecting) return { status: "failed", reason: "Check the pack's extension.json and Markdown files. Choose a valid .arke-extension up to 3 MiB." };
    return { status: "failed", reason: "The pack could not be changed. Check the file and review the latest version." };
  }
}
