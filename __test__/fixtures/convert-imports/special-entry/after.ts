import * as SemVer from "@effected/sample/SemVer";
import { NodeSample } from "@effected/sample/node";
import type { SampleServer } from "@effected/sample/testing";

export const options: NodeSample.LayerOptions = {};
export const layer = NodeSample.makeLayer(options);
export const other = NodeSample.layer;
export const server = (value: SampleServer.SampleServer) => SemVer.parse(String(value));
