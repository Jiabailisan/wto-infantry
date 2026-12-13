options no_aot
options no_global_variables = false
options no_global_heap = true
require ecs
require app
require MPlayer
require Unit
require %game.events
require %game.player_events

// ===========================================================================
// WTO infantry mod  |  file: wto_inf_restore_control.das   (fallback, v2)
// Mod path: client/packs/game.vromfs.bin/game/infantry/es/wto_inf_restore_control.das
// Log prefix: [WTO_INF]
// ASCII only on purpose: das sources are ASCII.
//
// PURPOSE (unchanged): in the offline local host, after the controlled soldier
// dies or after a drone crashes, the native flow sometimes never hands control
// back to the still-alive soldier the player owns (owned OK, controlled null).
// This file hands it back.
//
// WHY v2 EXISTS: crash of 2026-12-10 21:49 (clog 11568:71193-71223).
//   The drone died (71033, uav_inf_strike_drone), the client moved the GUI to
//   GUI_STATE_END_EVENT_CAMERA (71193-71194) on the SAME frame, and the old
//   script fired its fixed 2.0 s timer right there (71195 restore control ->
//   71196 setControlledUnit -> 71198 controlledHeroEid -> fatal dump).
//   In that frame the controlled unit was still the DEAD drone eid 01022c04,
//   i.e. the native unbind had not happened yet. Forcing a control switch on
//   top of a pending native switch is what we must stop doing.
//
// THE THREE BEHAVIOUR CHANGES (all of them matter)
//   1) ACTION ONLY WHEN controlled == null. If a controlled unit exists but is
//      dead / delayed, we do nothing at all: the native path owns that
//      transition and finishes on its own (~2 s after a crash). That single
//      rule removes the crash window.
//   2) PERSISTENCE >= 5 s (WTO_INF_RC_DELAY), not the old fixed 2.0 s. 5 s also
//      clears the native 715.86 crash -> 717.86 END_EVENT_CAMERA transition,
//      so we can never land on the same frame as that migration.
//   3) ONE ATTEMPT PER LOSS EPISODE (WTO_INF_RC_MAX_ATTEMPTS = 1). The counter
//      is reset only when a live controlled unit is seen again, i.e. when the
//      episode is really over. A failed attempt therefore cannot loop.
//      Raise the constant to 2/3 and WTO_INF_RC_RETRY_GAP spaces the retries.
//   4) Diagnostics: every decision logs owned / controlled entity ids, so the
//      next crash can be compared against a healthy run.
//
// API used is exactly the API the deployed version used (it compiled and ran
// in game): player_get_by_eid (vehicle_seat_controlled_unit.das:54),
// getControlledUnit (same file :57), getOwnedUnit (spawn_on_squadmates.das:329),
// Unit.eid/isAlive/isDelayed/isHuman (unit/*.das, e.g. ammo_stowage.das:827),
// sendEventImmediate + CmdPlayerSetControlledUnit (vehicle_seat_controlled_unit
// .das:60, gamecommon/player_events.das:6).
// ===========================================================================

// seconds of controlled==null before we act (was: fixed 2.0 s)
let private WTO_INF_RC_DELAY = 5.0
// attempts allowed per loss episode (1 = strictly once)
let private WTO_INF_RC_MAX_ATTEMPTS = 1
// minimum spacing between attempts when MAX_ATTEMPTS > 1 (0 = no spacing)
let private WTO_INF_RC_RETRY_GAP = 15.0
// how long a dead-but-not-released controlled unit may last before a warning
let private WTO_INF_RC_DEAD_WARN = 10.0
// extra diagnostic warning period while stuck after our single attempt
let private WTO_INF_RC_STUCK_WARN = 60.0

// Global state: value types only (no_global_heap).
// time at which 'controlled' first became null in this episode
var private wto_inf_rc__lostSince : float = -1.0
// time at which 'controlled' was first seen dead / delayed in this episode
var private wto_inf_rc__deadSince : float = -1.0
// attempts already spent in this episode
var private wto_inf_rc__attempts : int = 0
var private wto_inf_rc__lastAttemptAt : float = -1.0
var private wto_inf_rc__lastWarnAt : float = -1.0
// restores this file actually executed (lifetime, for the log). A recovery the
// native path performs on its own does not count: the counter must answer
// "how often did the fallback fire", not "how often did control come back".
var private wto_inf_rc__restored : int = 0

def private wto_inf_rc_reset_episode()
  wto_inf_rc__lostSince = -1.0
  wto_inf_rc__deadSince = -1.0
  wto_inf_rc__attempts = 0
  wto_inf_rc__lastAttemptAt = -1.0
  wto_inf_rc__lastWarnAt = -1.0

[es(tag=server, REQUIRE=player)]
def wto_inf_restore_control_es(info : ParallelUpdateFrameDelayed; eid : EntityId; is_local : bool)
  if !is_local
    return
  // Clock rewind guard across matches / missionRestart (curTime resets to 0.0).
  if wto_inf_rc__lostSince > info.curTime || wto_inf_rc__deadSince > info.curTime || wto_inf_rc__lastAttemptAt > info.curTime || wto_inf_rc__lastWarnAt > info.curTime
    wto_inf_rc_reset_episode()
  var player = player_get_by_eid(eid)
  if player == null
    return

  let owned = getOwnedUnit(*player)
  let controlled = getControlledUnit(*player)

  var ownedEid = 0u
  var ownedAlive = false
  if owned != null
    ownedEid = uint(owned.eid)
    ownedAlive = owned.isHuman && owned.isAlive && !owned.isDelayed

  var ctrlEid = 0u
  var ctrlAlive = false
  var ctrlDelayed = false
  if controlled != null
    ctrlEid = uint(controlled.eid)
    ctrlAlive = controlled.isAlive
    ctrlDelayed = controlled.isDelayed

  // ---- case 1: healthy. A live controlled unit means the episode is over.
  if controlled != null && ctrlAlive && !ctrlDelayed
    if wto_inf_rc__attempts > 0 || wto_inf_rc__lostSince >= 0.0 || wto_inf_rc__deadSince >= 0.0
      print("[WTO_INF] control ok again player={uint(eid)} owned={ownedEid} controlled={ctrlEid} attempts={wto_inf_rc__attempts} restores={wto_inf_rc__restored} t={info.curTime}\n")
    wto_inf_rc_reset_episode()
    return

  // ---- case 2: a controlled unit exists but is dead / still delayed.
  //      DO NOT ACT. This is the crash case: the native switch is in flight
  //      (drone crash -> LOOSE_CAMERA -> END_EVENT_CAMERA, ~2 s).
  if controlled != null
    wto_inf_rc__lostSince = -1.0
    if wto_inf_rc__deadSince < 0.0
      wto_inf_rc__deadSince = info.curTime
      print("[WTO_INF] wait native: controlled unit is dead/pending player={uint(eid)} owned={ownedEid} controlled={ctrlEid} alive={ctrlAlive ? 1 : 0} delayed={ctrlDelayed ? 1 : 0} t={info.curTime}\n")
      return
    if info.curTime - wto_inf_rc__deadSince >= WTO_INF_RC_DEAD_WARN
      wto_inf_rc__deadSince = info.curTime
      print("[WTO_INF] WARN controlled unit still dead/unreleased after {WTO_INF_RC_DEAD_WARN}s player={uint(eid)} owned={ownedEid} controlled={ctrlEid} t={info.curTime}\n")
    return

  // ---- case 3: no controlled unit at all.
  wto_inf_rc__deadSince = -1.0
  // explicit null test right before the dereference below, same shape as the
  // deployed version and as vehicle_seat_controlled_unit.das:54-60
  if owned == null
    wto_inf_rc__lostSince = -1.0
    return
  if !ownedAlive
    wto_inf_rc__lostSince = -1.0
    return

  // one attempt per episode; after that we only report.
  // With the default MAX_ATTEMPTS = 1 this is strictly once: no retry until a
  // live controlled unit is seen again (wto_inf_rc_reset_episode).
  if wto_inf_rc__attempts >= WTO_INF_RC_MAX_ATTEMPTS
    if wto_inf_rc__lastWarnAt < 0.0 || info.curTime - wto_inf_rc__lastWarnAt >= WTO_INF_RC_STUCK_WARN
      wto_inf_rc__lastWarnAt = info.curTime
      print("[WTO_INF] WARN still uncontrolled, attempt budget spent player={uint(eid)} owned={ownedEid} controlled=0 attempts={wto_inf_rc__attempts} t={info.curTime}\n")
    return
  if wto_inf_rc__attempts > 0 && wto_inf_rc__lastAttemptAt >= 0.0 && info.curTime - wto_inf_rc__lastAttemptAt < WTO_INF_RC_RETRY_GAP
    return

  if wto_inf_rc__lostSince < 0.0
    wto_inf_rc__lostSince = info.curTime
    print("[WTO_INF] lost control player={uint(eid)} owned={ownedEid} ownedAlive=1 controlled=0 t={info.curTime}\n")
    return
  if info.curTime - wto_inf_rc__lostSince < WTO_INF_RC_DELAY
    return

  // ---- act (at most once per episode)
  wto_inf_rc__attempts++
  wto_inf_rc__restored++
  wto_inf_rc__lastAttemptAt = info.curTime
  let waited = info.curTime - wto_inf_rc__lostSince
  wto_inf_rc__lostSince = -1.0
  print("[WTO_INF] restore control player={uint(eid)} owned={ownedEid} controlled=0 waited={waited} attempt={wto_inf_rc__attempts} t={info.curTime}\n")
  sendEventImmediate(eid, CmdPlayerSetControlledUnit(toEid = owned.eid))

// ===========================================================================
// DIFF VS THE DEPLOYED VERSION (read this before deploying)
// ---------------------------------------------------------------------------
//  old : acted whenever (controlled == null || controlled dead) for 2.0 s.
//  new : - never acts while a controlled unit exists (dead or not);
//        - waits 5.0 s of continuous controlled==null;
//        - one attempt per episode, reset only by seeing a live controlled unit;
//        - logs owned / controlled eids before and after;
//        - restores counts only the hand-backs this file performed, so a
//          native recovery no longer inflates it; DEAD_WARN 30 s -> 10 s;
//        - adds no_global_heap = true (globals are value types only);
//        - every variable renamed with the wto_inf_rc__ prefix so a partial
//          file replacement cannot inherit stale state from the old file.
//
// RISKS
// ---------------------------------------------------------------------------
// R1  a genuinely stuck-dead controlled unit is now never released by us. If
//     the client never unbinds it, the player stays in END_EVENT_CAMERA and can
//     only respawn/leave. The WARN line above is the signal for that case; it
//     is a deliberate trade against reproducing the fatal crash.
// R2  the single attempt can fail (e.g. the unit is not ready yet) and there is
//     no second try in that episode. Raise WTO_INF_RC_MAX_ATTEMPTS to 2 if that
//     ever shows up in a log; WTO_INF_RC_RETRY_GAP spaces the retries.
// R3  the crash is native (23 frames of aces! with no symbols). This file only
//     removes the trigger by not acting in the window, it does not fix the
//     engine. If a crash still happens with no [WTO_INF] restore line in that
//     frame, our script was not the trigger.
// R4  detection granularity is the frame; a 5 s window cannot collide with the
//     ~2 s native camera migration.
//
// HOW TO VERIFY FROM THE LOG
// ---------------------------------------------------------------------------
// 1) healthy drone crash should now log, in this order:
//      [WTO_INF] wait native: controlled unit is dead/pending ... controlled=<drone eid>
//      [WTO_INF] lost control ... controlled=0        (after the native release)
//      [WTO_INF] restore control ... waited=5.0.. attempt=1
//      [WTO_INF] control ok again ... restores=1
//    and NO 'restore control' line on the crash frame itself.
// 2) if the log stops at wait native with no follow-up, R1 happened.
// 3) if it stops at restore control with no control ok again, R2 happened.
// ===========================================================================