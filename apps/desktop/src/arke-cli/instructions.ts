/**
 * What a client's model is told when it connects (SPEC-067 R-38). Two limits, both tested:
 *
 * - 4,096 characters in all. A client passes these into every conversation, so they are paid for
 *   whether or not Arke is used in it.
 * - The first 512 stand alone. Some clients keep only the head of a server's instructions, and a
 *   model that reads only that much must still know the one rule that matters: a change is a card
 *   the person decides, never something to assume.
 *
 * Plain words, and Arke's own: the tool descriptions use the same ones.
 */
export const ARKE_INSTRUCTIONS_HEAD =
  "Arke Studio is the person's desktop app for building a story world and making films, books and series from it. "
  + "These tools work in the world open in the Studio. Reads are free and change nothing. "
  + "Every change is a card the person approves: nothing runs before that, and its cost is quoted on it. "
  + "Call describe_action before prepare_action. Never decide a card for the person, and never say one was approved until its state says so. "
  + "No tools listed? Ask the person to open Arke Studio, then reconnect.";

export const ARKE_INSTRUCTIONS = [
  ARKE_INSTRUCTIONS_HEAD,
  "Words. world: one story's folder; everything below lives in it. canon: what the world has decided, one statement per entry. "
  + "sheet: a character, place or faction. production: something made from a world, such as a film, a novel, an audiobook or a graphic novel. "
  + "scene and shot: how a production's story is written for the screen; a shot names the sheets in it. board: the picture planned for a shot. "
  + "take: one generated result, one attempt at one shot; a take is never edited. cut: a production's edited timeline.",
  "Reading. list_worlds names the worlds and which one is open; every other tool reads the open one. To read another, ask the person to open it. "
  + "get_studio_status says what the Studio has installed, running and configured; read it before proposing work that needs an engine or a provider. "
  + "Search before assuming: search_canon, search_sheets and list_entities find things; get_entry, get_sheet and get_production read one whole. "
  + "A read answers with a checkReceiptId. Keep it.",
  "Changing. First, describe_action with the kind of action, for its fields. "
  + "Then prepare_action with the actions, passing in checkReceiptIds the reads this session made that the work rests on. A read from another session does not count: read again. "
  + "The answer is one card for each action: its id, its state, and the question the person is asked. "
  + "When your client can ask, the person answers there and the card comes back decided. "
  + "The person may approve all cards like one; a later card then comes back approved by a session grant. Say it was approved by their grant. "
  + "Some cards are decided only in Arke Studio: one that spends money, installs a component, opens a chooser on the PC or clones a voice, and every card when your client cannot ask. Say so, and offer to wait. "
  + "get_action reads a card. wait_for_action waits up to two minutes for its decision. A card still pending is not approved. "
  + "Do not prepare the same work again because a card is waiting.",
  "Setup. To install a component get_studio_status lists under setup, pass prepare_action {\"kind\":\"setup-install\",\"componentId\":\"<its id>\"}. An approved install has started, not finished; get_studio_status shows its progress. "
  + "Keys, sign-ins, remote access and pairing are the person's alone: open_settings with the page shows it to them, and you say what to do there.",
  "Spend. Anything that costs money shows its price on its card before it runs. Give the person that figure as written; never round it or guess one.",
  "When a tool answers that Arke Studio is not running, or that this agent is not paired, give the person that line as it is. It names the command that fixes it.",
].join("\n\n");
