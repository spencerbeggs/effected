import { type LayerOptions, SampleServer, makeNodeLayer, parse } from "@effected/sample";
import { NodeSample } from "@effected/sample/node";

export const options: LayerOptions = {};
export const layer = makeNodeLayer(options);
export const other = NodeSample.layer;
export const server = (value: SampleServer) => parse(String(value));
