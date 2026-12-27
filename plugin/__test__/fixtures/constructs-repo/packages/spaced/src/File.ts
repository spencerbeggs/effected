/**
 * Whole files, read and replaced.
 *
 * @packageDocumentation
 */
import { Schema } from "effect";

/**
 * A read that found nothing at `path`.
 *
 * @public
 */
export class FileMissing extends Schema.Class<FileMissing>("FileMissing")({ path: Schema.String }) {}

/**
 * Reads a file as text | bytes.
 *
 * @public
 */
export const read = (path: string): string => path;

/**
 * Downloads a file.
 *
 * @public
 */
export const fetch = (url: string): string => url;
