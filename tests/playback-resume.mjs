// Watch-position resume rules shared by all players (YouTube-style continue).
import assert from 'node:assert/strict';
import {
  getResumeTarget,
  mergeRemoteProgress,
} from '../src/services/playbackProgressService.ts';

const movie = (patch = {}) => ({
  kind: 'movie',
  tmdbId: 550,
  seconds: 600,
  duration: 6000,
  updatedAt: 1,
  ...patch,
});
const episode = (patch = {}) => ({
  kind: 'tv',
  tmdbId: 1396,
  season: 2,
  episode: 5,
  seconds: 900,
  duration: 2700,
  updatedAt: 1,
  ...patch,
});

assert.equal(getResumeTarget(null, { kind: 'movie' }), 0);
assert.equal(getResumeTarget(movie(), { kind: 'movie' }), 600);
assert.equal(getResumeTarget(movie(), { kind: 'movie', duration: 6000 }), 600);
// Near the end (or finished) the film restarts from the beginning.
assert.equal(getResumeTarget(movie({ seconds: 5990 }), { kind: 'movie', duration: 6000 }), 0);
assert.equal(getResumeTarget(movie({ finished: true }), { kind: 'movie' }), 0);
// "Opened in player" placeholders and tiny positions do not seek.
assert.equal(getResumeTarget(movie({ seconds: 0, isEstimated: true }), { kind: 'movie' }), 0);
assert.equal(getResumeTarget(movie({ seconds: 0, isEstimated: false }), { kind: 'movie' }), 0);
assert.equal(getResumeTarget(movie({ seconds: 10 }), { kind: 'movie' }), 0);
// Near the end according to the player's real duration also restarts.
assert.equal(getResumeTarget(movie({ duration: undefined, seconds: 3000 }), { kind: 'movie', duration: 3000 }), 0);
// Without any known duration the stored position is still used.
assert.equal(getResumeTarget(movie({ duration: undefined, seconds: 5900 }), { kind: 'movie' }), 5900);
// TV progress resumes only on the same season/episode.
assert.equal(getResumeTarget(episode(), { kind: 'tv', season: 2, episode: 5 }), 900);
assert.equal(getResumeTarget(episode(), { kind: 'tv', season: 2, episode: 6 }), 0);
assert.equal(getResumeTarget(episode(), { kind: 'tv', season: 1, episode: 5 }), 0);
// Legacy 8% placeholder values are filtered by TorrentPlayer; generic rule keeps valid numbers.
assert.equal(getResumeTarget(episode({ seconds: 16 }), { kind: 'tv', season: 2, episode: 5 }), 16);

// --- Account history merge: fresh device must not overwrite saved progress ---

const merge = (localEntry, remoteEntry, hasPendingSave = true, existedBeforeSync = false) =>
  mergeRemoteProgress({ localEntry, remoteEntry, hasPendingSave, existedBeforeSync });

// Fresh device: playback started at 0:00 while the account history was still
// loading; the saved position from the account wins and the blind save is dropped.
{
  const local = movie({ seconds: 3, updatedAt: 200 });
  const remote = movie({ seconds: 600, updatedAt: 100 });
  const result = merge(local, remote);
  assert.equal(result.entry.seconds, 600);
  assert.equal(result.dropPending, true);
}
// Fresh device opening /watch/series/:id: S1E1 auto-mounted for a moment while
// S3E7 was saved on the account -> the account episode wins.
{
  const local = episode({ season: 1, episode: 1, seconds: 4, updatedAt: 200 });
  const remote = episode({ season: 3, episode: 7, seconds: 900, updatedAt: 100 });
  const result = merge(local, remote);
  assert.equal(result.entry.season, 3);
  assert.equal(result.entry.episode, 7);
  assert.equal(result.entry.seconds, 900);
  assert.equal(result.dropPending, true);
}
// Account has only an "opened in player" marker for another episode: it still
// tells which episode the viewer stopped at.
{
  const local = episode({ season: 1, episode: 1, seconds: 4, updatedAt: 200 });
  const remote = episode({ season: 3, episode: 7, seconds: 0, isEstimated: true, updatedAt: 100 });
  const result = merge(local, remote);
  assert.equal(result.entry.season, 3);
  assert.equal(result.entry.episode, 7);
  assert.equal(result.dropPending, true);
}
// Existing offline progress on this device (newer than the account) is kept.
{
  const local = movie({ seconds: 1200, updatedAt: 300 });
  const remote = movie({ seconds: 600, updatedAt: 100 });
  const result = merge(local, remote, true, true);
  assert.equal(result.entry.seconds, 1200);
  assert.equal(result.dropPending, false);
}
// Account progress saved on another device AFTER the local pending save wins.
{
  const local = movie({ seconds: 600, updatedAt: 100 });
  const remote = movie({ seconds: 1200, updatedAt: 300 });
  const result = merge(local, remote, true, true);
  assert.equal(result.entry.seconds, 1200);
  assert.equal(result.dropPending, true);
}
// An "opened in player" placeholder never replaces real saved progress.
{
  const local = movie({ seconds: 0, isEstimated: true, updatedAt: 400 });
  const remote = movie({ seconds: 600, updatedAt: 100 });
  const result = merge(local, remote, true, true);
  assert.equal(result.entry.seconds, 600);
  assert.equal(result.dropPending, true);
}
// Without unsynced local changes the account copy is the source of truth.
{
  const local = movie({ seconds: 600, updatedAt: 999 });
  const remote = movie({ seconds: 1200, updatedAt: 100 });
  const result = merge(local, remote, false, true);
  assert.equal(result.entry.seconds, 1200);
  assert.equal(result.dropPending, false);
}
// Metadata missing from the account row is filled in from the local copy.
{
  const local = episode({ title: 'Сериал', posterPath: '/p.jpg', duration: 2700, updatedAt: 100 });
  const remote = episode({ title: '', posterPath: null, duration: undefined, updatedAt: 300 });
  const result = merge(local, remote, false, true);
  assert.equal(result.entry.title, 'Сериал');
  assert.equal(result.entry.posterPath, '/p.jpg');
  assert.equal(result.entry.duration, 2700);
}

console.log('OK: playback resume targets and account-history merge');
