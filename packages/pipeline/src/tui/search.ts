import type { Recording } from '../recording.js';
import { grep } from '../operations.js';
import type { TuiState } from './state.js';
import { findFrameAtTime } from './frame-cache.js';

export interface SearchResult {
  time: number;
  context: string;
}

/** Execute a search and update state with results. */
export function executeSearch(state: TuiState, rec: Recording, query: string): TuiState {
  if (!query) {
    return { ...state, searchResults: [], searchIndex: -1, searchQuery: '' };
  }

  const results = grep(rec, query);

  if (results.length === 0) {
    return {
      ...state,
      searchResults: [],
      searchIndex: -1,
      searchQuery: query,
      message: `No matches for "${query}"`,
      messageExpiry: Date.now() + 3000,
      dirty: true,
    };
  }

  // Jump to first result at or after current time
  let startIdx = 0;
  for (let i = 0; i < results.length; i++) {
    if (results[i].time >= state.currentTimeMs) {
      startIdx = i;
      break;
    }
  }

  const frameIdx = findFrameAtTime(state.frames, results[startIdx].time);

  return {
    ...state,
    searchResults: results,
    searchIndex: startIdx,
    searchQuery: query,
    currentFrameIndex: frameIdx,
    currentTimeMs: state.frames[frameIdx]?.timeMs ?? 0,
    playback: 'paused',
    message: `${results.length} matches for "${query}"`,
    messageExpiry: Date.now() + 3000,
    dirty: true,
  };
}

/** Jump to the next search result. */
export function searchNext(state: TuiState): TuiState {
  if (state.searchResults.length === 0) return state;

  const idx = (state.searchIndex + 1) % state.searchResults.length;
  const frameIdx = findFrameAtTime(state.frames, state.searchResults[idx].time);

  return {
    ...state,
    searchIndex: idx,
    currentFrameIndex: frameIdx,
    currentTimeMs: state.frames[frameIdx]?.timeMs ?? 0,
    playback: 'paused',
    dirty: true,
  };
}

/** Jump to the previous search result. */
export function searchPrev(state: TuiState): TuiState {
  if (state.searchResults.length === 0) return state;

  const idx = (state.searchIndex - 1 + state.searchResults.length) % state.searchResults.length;
  const frameIdx = findFrameAtTime(state.frames, state.searchResults[idx].time);

  return {
    ...state,
    searchIndex: idx,
    currentFrameIndex: frameIdx,
    currentTimeMs: state.frames[frameIdx]?.timeMs ?? 0,
    playback: 'paused',
    dirty: true,
  };
}
