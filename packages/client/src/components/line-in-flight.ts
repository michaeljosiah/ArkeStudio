import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { askWorldChatSendStatus, subscribeWorldChatSendResults, worldChatSendAnswer, type ConnectionStatus } from "../lib/store.js";
import { useConversationState } from "./global-chat-context.js";

/** A line sent and not yet answered: its request, the words as the box held them, and where. */
interface InFlight {
  requestId: string;
  draft: string;
  conversationId: string;
  /** The store's count of rejoins when it went, or when it was last asked after. */
  rejoins: number;
}

/**
 * A line said into a conversation stays in its box until the coordinator has taken it (issue 3442).
 *
 * World Chat and Builder Chat cleared the box the moment a line went. A line the coordinator then
 * refused — a reply already running in another window, the world closed, a request the transport
 * could not read — was gone: nothing left to send again, and nothing saying why. Now the words stay
 * where they were, held while the line is in flight. Taken, they clear; refused, they are there to
 * send again, and what refused them is said beneath the box, as a page's ask says "Not sent".
 *
 * The answer is the coordinator's, for the line's request (PR 1232), and the store keeps the recent
 * ones, so a composer moved or redrawn while its line was out still finds its answer. A connection
 * lost on the way loses the answer, so after a rejoin the coordinator is asked where the line
 * stands, once per rejoin, as a page's ask is.
 */
export function useLineInFlight({ worldId, draft, setDraft, connection, rejoins }: {
  worldId: string | undefined;
  draft: string;
  setDraft: Dispatch<SetStateAction<string>>;
  connection: ConnectionStatus;
  rejoins: number;
}) {
  const [line, setLine] = useConversationState<InFlight | null>("lineInFlight", null);
  const [notSent, setNotSent] = useConversationState<string | null>("notSent", null);
  // Answers arrive between renders; noted, the effect below reads them.
  const [answers, setAnswers] = useState(0);
  const awaited = useRef<string | undefined>(undefined);
  awaited.current = line?.requestId;
  useEffect(() => subscribeWorldChatSendResults((result) => {
    if (result.requestId === awaited.current) setAnswers((n) => n + 1);
  }), []);
  useEffect(() => {
    if (line === null) return;
    const answer = worldChatSendAnswer(line.requestId);
    if (answer?.admitted === true) {
      // Only words still as they went: anything typed since is the author's next line.
      setDraft((current) => (current === line.draft ? "" : current));
      setLine(null);
    } else if (answer?.admitted === false) {
      setNotSent(answer.detail ?? "not taken");
      setLine(null);
    } else if (connection === "open" && rejoins !== line.rejoins && worldId !== undefined) {
      askWorldChatSendStatus(worldId, line.conversationId, line.requestId);
      setLine({ ...line, rejoins });
    }
    // The setters are the conversation's own and stable; where the line stands decides.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line, answers, connection, rejoins, worldId]);
  // An emptied box has nothing left that was not sent.
  useEffect(() => {
    if (notSent !== null && draft.trim() === "") setNotSent(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, notSent]);
  return {
    /** A line is out and unanswered: the box holds it, and nothing else is said over it. */
    sending: line !== null,
    /** What refused the line now back in the box, for "Not sent · …"; null when nothing did. */
    notSent,
    /** The line went under this request: keep its words until it is answered. */
    went: (requestId: string, words: string, conversationId: string) => {
      setNotSent(null);
      setLine({ requestId, draft: words, conversationId, rejoins });
    },
  };
}
