import { Git } from "@effected/git";
import { Layer } from "effect";
import { Action } from "../../../../src/Action.js";
import { Checkout } from "../../../../src/Checkout.js";

await Action.run(
	Checkout.use((checkout) => checkout.cleanup()),
	{ layer: Checkout.layer.pipe(Layer.provide(Git.layer)) },
);
