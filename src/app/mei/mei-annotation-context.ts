import { MeiMappingProfileV2 } from '@monodi/core/mei';
import type { RootContainer } from '../types/model';

/**
 * The MEI profile that is active in the open project. The editor's context menu reads it to know which
 * schema and which favourite attributes to offer, without every component loading the settings itself.
 * Set when the project settings are loaded or saved (`sanitizeSettings` in api.service.ts), like the note flags.
 */
let active: MeiMappingProfileV2 | undefined;

export function setActiveMeiProfile(profile: MeiMappingProfileV2 | undefined): void {
  active = profile;
}

export function getActiveMeiProfile(): MeiMappingProfileV2 | undefined {
  return active;
}

/**
 * The document that is open in the editor. The dialog "MEI attributes" reads it to offer rules with a scope (this syllable,
 * this line, this document) and to store them in `RootContainer.meiRules`. Set by the document page each time its content
 * changes, and cleared when the page closes.
 */
let activeDocument: RootContainer | undefined;

export function setActiveMeiDocument(root: RootContainer | undefined): void {
  activeDocument = root;
}

export function getActiveMeiDocument(): RootContainer | undefined {
  return activeDocument;
}
