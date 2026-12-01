import assert from "node:assert/strict";
import { it } from "node:test";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { parseHTML } from "linkedom";
import { newId, type ArkeSetupBody, type ConversationActionCard } from "@arke-studio/contracts";
import { ConversationPermissionCard } from "../src/components/conversation.js";

/*
 * The setup card (SPEC-067 R-30; design turn 290, frames 290d to 290f): a paired agent asks to
 * install a managed component. Its rows are what it does, in one order, and nothing is said over
 * or under them; a card that cannot run names the fact on its row and on its Approve.
 */

const GB = 1024;
const COMFY = { name: "ComfyUI", version: "v0.38.0", downloadMb: 1995, licence: "GPL-3.0", source: "github.com/Comfy-Org/ComfyUI" };
const KREA = { name: "Krea 2 · weights", downloadMb: 17_776, licence: "Krea 2 Community License", source: "huggingface.co/Comfy-Org/Krea-2" };
function card(body: Omit<ArkeSetupBody, "family" | "componentId">, more: Partial<ConversationActionCard> = {}): ConversationActionCard {
  const blocked = body.blocked?.reason;
  return { actionId: newId("act"), conversationId: newId("cv"), turnId: newId("turn"), worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC",
    actorId: "local-user", scope: "world", actionKind: "agent-setup-install", authorityKind: "setup", cardFamily: "setup",
    targets: [{ kind: "world", id: "01J8F3K2QW9VZX4N7M0RTYB6HC" }], payloadDigest: "a".repeat(64), baseObservations: [], dependencies: [], createdAt: "2026-12-01T12:00:00Z",
    authority: { kind: "setup", id: "act_setup" }, authorityRevision: 1, previewDigest: "b".repeat(64),
    shown: { title: `Install ${body.adds.at(-1)!.name}`, consequence: "Downloads and installs it on this PC.", affectedTargets: [{ kind: "world", id: "01J8F3K2QW9VZX4N7M0RTYB6HC" }], ripples: [],
      permissionReason: "external-network-action", body: { family: "setup", componentId: "comfyui-runtime", ...body } },
    status: "pending", preparedAt: "2026-12-01T12:00:00Z", availableDecisions: blocked ? ["deny"] : ["approve", "deny"],
    ...(blocked ? { blockedReason: blocked, approvalBlockedReason: blocked } : {}), ...more } as ConversationActionCard;
}
const draw = (action: ConversationActionCard) => parseHTML(renderToString(<MemoryRouter><ConversationPermissionCard action={action} conversationSeq={3} /></MemoryRouter>)).document;
const rows = (document: Document) => [...document.querySelectorAll(".fy-actioncard__record > .fy-actioncard__change")].map(row => [row.querySelector("strong")!.textContent, row.querySelector("span")!.textContent]);
const press = (document: Document, name: string) => [...document.querySelectorAll(".fy-actioncard__actions button")].find(button => button.textContent === name);

it("draws Install ComfyUI as its rows: adds, download, on disk, free, needs, this PC, licence", () => {
  const document = draw(card({ adds: [COMFY], downloadMb: 1995, diskMb: 8200, free: [{ volume: "D:", freeMb: 212 * GB, shortMb: 0 }], needs: "NVIDIA GPU", machine: "NVIDIA GPU · 12 GB" }));
  assert.equal(document.querySelector("h3")!.textContent, "Install ComfyUI");
  assert.equal(document.querySelector(".fy-actioncard__status")!.textContent, "Needs your decision");
  assert.deepEqual(rows(document), [
    ["Adds", "ComfyUI · v0.38.0 · 1.9 GB"], ["Download", "1.9 GB"], ["On disk", "8.0 GB"], ["Free", "212.0 GB on D:"],
    ["Needs", "NVIDIA GPU"], ["This PC", "NVIDIA GPU · 12 GB"], ["Licence", "GPL-3.0 · github.com/Comfy-Org/ComfyUI"],
  ]);
  assert.equal(document.querySelector(".fy-actioncard__consequence"), null, "no sentence over the rows");
  assert.equal(document.querySelectorAll(".fy-actioncard__notice").length, 0, "and no line under them");
  assert.equal(document.querySelector(".fy-actioncard__change--blocked"), null);
  assert.deepEqual([press(document, "Approve")!.hasAttribute("disabled"), !!press(document, "Deny")], [false, true]);
});

it("blocked on disk: the Free row in the warning colour, Approve off with the reason as its title, Deny still there", () => {
  const document = draw(card({ adds: [COMFY], downloadMb: 1995, diskMb: 8200, free: [{ volume: "D:", freeMb: 5222, shortMb: 2978 }], needs: "NVIDIA GPU", machine: "NVIDIA GPU · 12 GB",
    blocked: { fact: "disk", reason: "Not enough space on D:" } }));
  const warned = [...document.querySelectorAll(".fy-actioncard__change--blocked")].map(row => row.querySelector("strong")!.textContent);
  assert.deepEqual(warned, ["Free"]);
  assert.deepEqual(rows(document).find(([label]) => label === "Free"), ["Free", "5.1 GB on D: · 2.9 GB short"]);
  const approve = press(document, "Approve")!;
  assert.deepEqual([approve.hasAttribute("disabled"), approve.getAttribute("title")], [true, "Not enough space on D:"]);
  assert.ok(press(document, "Deny"));
  assert.equal(document.querySelectorAll(".fy-actioncard__notice").length, 0, "the reason is on the row and the press, not a line of its own");
});

it("blocked on hardware warns This PC; a closure of two lists both, dependencies first, with a licence line each", () => {
  const blocked = draw(card({ adds: [COMFY], downloadMb: 1995, diskMb: 8200, free: [{ volume: "D:", freeMb: 212 * GB, shortMb: 0 }], needs: "NVIDIA GPU", machine: "no NVIDIA GPU",
    blocked: { fact: "hardware", reason: "This PC has no NVIDIA GPU" } }));
  assert.deepEqual([...blocked.querySelectorAll(".fy-actioncard__change--blocked")].map(row => row.querySelector("span")!.textContent), ["no NVIDIA GPU"]);
  assert.equal(press(blocked, "Approve")!.getAttribute("title"), "This PC has no NVIDIA GPU");

  const two = draw(card({ adds: [COMFY, KREA], downloadMb: 19_771, diskMb: 25_976, free: [{ volume: "D:", freeMb: 212 * GB, shortMb: 0 }],
    needs: "NVIDIA GPU · 10 GB · 30 GB RAM", machine: "NVIDIA GPU · 12 GB · 32 GB RAM" }));
  assert.equal(two.querySelector("h3")!.textContent, "Install Krea 2 · weights");
  assert.deepEqual(rows(two), [
    ["Adds", "ComfyUI · v0.38.0 · 1.9 GB"], ["", "Krea 2 · weights · 17.4 GB"], ["Download", "19.3 GB"], ["On disk", "25.4 GB"], ["Free", "212.0 GB on D:"],
    ["Needs", "NVIDIA GPU · 10 GB · 30 GB RAM"], ["This PC", "NVIDIA GPU · 12 GB · 32 GB RAM"],
    ["Licence", "GPL-3.0 · github.com/Comfy-Org/ComfyUI"], ["", "Krea 2 Community License · huggingface.co/Comfy-Org/Krea-2"],
  ]);
});

it("leaves out a row nothing was measured for, and keeps the rest", () => {
  const document = draw(card({ adds: [COMFY], downloadMb: 1995, diskMb: 8200, free: [], needs: "NVIDIA GPU", machine: null }));
  assert.deepEqual(rows(document).map(([label]) => label), ["Adds", "Download", "On disk", "Needs", "Licence"]);
});

it("once installed it reads as any completed card, with its rows under Review details", () => {
  const done = draw(card({ adds: [COMFY], downloadMb: 1995, diskMb: 8200, free: [{ volume: "D:", freeMb: 212 * GB, shortMb: 0 }], needs: "NVIDIA GPU", machine: "NVIDIA GPU · 12 GB" },
    { status: "completed", availableDecisions: [], receipt: { kind: "setup", id: "act_setup", summary: "Install started: ComfyUI. Its progress is in Settings and in get_studio_status." } }));
  assert.equal(done.querySelector(".fy-actioncard__status")!.textContent, "Completed");
  assert.match(done.querySelector(".fy-actioncard__receipt")!.textContent ?? "", /Install started: ComfyUI\./);
  assert.equal(done.querySelectorAll(".fy-actioncard__actions button").length, 0);
});
