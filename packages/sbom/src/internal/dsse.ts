// The DSSE envelope: the bytes its signature covers, and its JSON form.
// https://github.com/secure-systems-lab/dsse/blob/master/protocol.md

import * as Base64 from "effect/encoding/Base64";

const encoder = new TextEncoder();

/**
 * `DSSEv1 <type length> <type> <payload length> <payload>`, separated by single
 * spaces, with both lengths in bytes and in decimal.
 *
 * @internal
 */
export const preAuthEncoding = (payloadType: string, payload: Uint8Array): Uint8Array => {
	const header = encoder.encode(`DSSEv1 ${encoder.encode(payloadType).length} ${payloadType} ${payload.length} `);
	const encoded = new Uint8Array(header.length + payload.length);
	encoded.set(header);
	encoded.set(payload, header.length);
	return encoded;
};

/**
 * A DSSE envelope with its one signature.
 *
 * @internal
 */
export interface DsseEnvelope {
	readonly payload: Uint8Array;
	readonly payloadType: string;
	readonly signature: Uint8Array;
}

/**
 * The envelope as `@sigstore/bundle` writes it, in a bundle and in a Rekor
 * entry alike: an empty member is left out, and no `keyid` is set.
 *
 * @internal
 */
export const envelopeJson = ({ payload, payloadType, signature }: DsseEnvelope) => ({
	...(payload.length === 0 ? {} : { payload: Base64.encode(payload) }),
	...(payloadType === "" ? {} : { payloadType }),
	signatures: [{ sig: Base64.encode(signature) }],
});
