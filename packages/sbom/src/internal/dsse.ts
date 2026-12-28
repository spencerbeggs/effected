// The DSSE pre-authentication encoding: the bytes a DSSE signature covers.
// https://github.com/secure-systems-lab/dsse/blob/master/protocol.md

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
