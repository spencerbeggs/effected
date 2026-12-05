import { sanitize } from "../../Fmt.js";

/**
 * Consumer text made safe for one row of a widget: sanitised as `Fmt.sanitize` does (no escape sequence, no other
 * control character, no bidi control and no invisible character), with each line break (CR, LF or CR LF) folded to
 * a space.
 *
 * @remarks
 * Every string a kit widget draws from data goes through it before it is measured or cut. Ink keeps SGR and OSC
 * sequences it is handed, so unsanitised text would paint colour at colour `none` and could plant a hyperlink whose
 * target differs from its label; and a widget's row budget counts one row per line, so a second line would push the
 * frame past the terminal, where Ink wipes the screen and its scrollback.
 *
 * A widget row is never exempt: there is no treatment to choose here, and no widget prop that keeps or reveals an
 * invisible or reordering character. A row is cut to its width cell by cell and drawn beside the kit's own glyphs,
 * so an override or an isolate kept in a label would act on the pointer, the hint and the cells after the cut. A
 * right-to-left label needs none: its letters, its joiners and one direction mark per run are drawn as given. Text
 * a program vouches for goes in a document, with `Doc.invisible("keep", …)`.
 *
 * @internal
 */
export const lineText = (text: string): string => sanitize(text).replace(/\r\n|\r|\n/g, " ");
