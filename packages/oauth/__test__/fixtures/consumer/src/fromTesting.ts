import { TestAuthServer } from "@effected/oauth/testing";
import { Effect } from "effect";

export const server = TestAuthServer.make({ expiresIn: 60 });
export const refusedOnce = Effect.andThen(server.next("refuse"), server.requests);
