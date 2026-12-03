import * as localforage from 'localforage';
import { NotesStore } from './notes-store';
import { PushCache } from './push-cache';
import { AnalysisStore } from './analysis/analysis-store';
import { WORKSPACE_SCHEMA_VERSION } from './schema';
import type { WorkspaceImportResult } from './workspace-io';

/**
 * Replaces the workspace in the browser storage with a parsed backup (`parseWorkspaceImport`). Used by the restore of
 * a backup on the Sources page and by "Merge workspace backups" (`workspace-merge/`). The caller clears the cache of
 * `APIService` (`invalidateCache()`) and reloads its lists afterwards.
 *
 * Throws if the backup was written by a later schema version than this app reads.
 */
export async function restoreWorkspace(data: WorkspaceImportResult): Promise<void> {
  if (data.schemaVersion > WORKSPACE_SCHEMA_VERSION) {
    throw new Error(`the file's schema version (${data.schemaVersion}) is newer than the version this app supports (${WORKSPACE_SCHEMA_VERSION}).`);
  }
  if (data.sources) await localforage.setItem('monodi_sources', data.sources);
  if (data.documents) await localforage.setItem('monodi_documents', data.documents);
  // One write per document, so that a very large workspace does not hit the structured-clone limit of IndexedDB.
  if (data.notesDict) await NotesStore.replaceAll(data.notesDict);
  if (data.settings) await localforage.setItem('monodi_settings', data.settings);
  // Saved analyses of the Analysis page come back with their results and ids (older files have none).
  if (data.analyses) await AnalysisStore.restoreAll(data.analyses);
  // A bulk write whose effect on single manuscripts is not known here: the next push does a full scan.
  await PushCache.invalidateAll();
}
