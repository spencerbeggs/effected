import { Envelope, Journal, JsonlEvent, Line } from "@effected/jsonl";
import { Schema } from "effect";

export const events = [JsonlEvent.make("state", { data: Schema.Struct({ round: Schema.Number }) })] as const;

// No return annotation: the emitted declaration has to name the types itself.
export const current = (text: string) => Envelope.lastValid(events, text);
export const lines = (text: string) => Line.split(text);

export class Mail extends Journal.Service<Mail>()("app/Mail", { events, config: { path: "mail.jsonl" } }) {}
