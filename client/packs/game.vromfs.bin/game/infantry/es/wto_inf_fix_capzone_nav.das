options no_aot
// ===========================================================================
// WTO infantry mod  |  file: wto_inf_fix_capzone_nav.das   (plan E, v2)
// Mod path: client/packs/game.vromfs.bin/game/infantry/es/wto_inf_fix_capzone_nav.das
// Log prefix: [WTO_INF_FIX]
// ASCII only on purpose: das sources are ASCII.
//
// WHY THIS FILE EXISTS (root cause, verified against the stock das below)
//   capture zones never get a navmesh point in this build, because:
//     capzone.das:194  `if pathfinder_is_loaded()`  gates the on_appear init;
//                      pathfinder_is_loaded() is false for the whole match
//                      (probe TICK lines: pf=0 pfAt=-1 from t=2.8s to t=680s),
//                      and that ES fires exactly once and never retries.
//     capzone.das:204  the EventLevelLoaded recompute has no pathfinder gate,
//                      but it runs BEFORE the capzone entities appear
//                      (EventLevelLoaded at app=16.9s, first zone tick at app=20.1s),
//                      so its query() finds nothing.
//     ai_walker_nodes.das:414-422  updateGoalCapzone rejects every zone whose
//                      capzone__hasNearestNavmeshPos is false -> no leader target
//                      -> regroupPosition stays float3() -> squad never moves.
//
// WHY v2 (this file) DOES NOT TOUCH THE PATHFINDER AT ALL
//   The v1 draft called get_lower_navmesh_pos / project_to_nearest_navmesh_point_*
//   / find_path and additionally bailed out on !pathfinder_is_loaded(), which makes
//   it a guaranteed no-op in exactly the broken build we are fixing. v2 instead
//   replays the stock *fallback* branch of the same function - the branch that
//   stock itself takes when no navmesh polygon can be found:
//     capzone.das:110-111  capzone__hasNearestNavmeshPos = true
//                          capzone__nearestNavmeshPos    = basePos (= transform[3])
//   and the stock guarantee that both point lists are non-empty:
//     capzone.das:170-173  if length(inside)==0  push(inside, center)
//                          if length(outside)==0 push(outside, center)
//   Nothing else in the stock function is replicated, because everything else
//   (the scatter loop, the respawn-base path validation) needs find_path.
//
//   The zone radius bookkeeping that stock does through
//   sendEvent(InitCapzoneRadius()) (capzone.das:175) -> init_capzone_radius
//   (capzone.das:298-305) is reproduced inline below with the same formula.
//   The event struct is declared inside capzone.das and is not visible here.
//
// SCOPE / REQUIRE split is taken verbatim from the stock ES signatures:
//   capzone.das:177  [es(tag=server, on_appear, REQUIRE_NOT=(moveable_capzone, sectoredCapzone))]
//   capzone.das:238  [es(tag=server, on_appear, REQUIRE=capzoneSector)]
//   moveable_capzone zones are excluded on purpose: stock excludes them from
//   BOTH init paths (capzone.das:177 and :210), so stock AI ignores them too.
//
// FRESHNESS: capzones appear ~3s after EventLevelLoaded, so this runs as a
// low-frequency poller (one pass per second) instead of an on_appear ES.
// Each zone is touched at most once (guard on capzone__hasNearestNavmeshPos).
// ===========================================================================

require ecs
require ecs.common
require math
require math.base
require DagorMath

// Poll period in seconds. Stock has no equivalent; 1 s keeps the cost at zero
// and still catches zones that appear long after level load.
let private WTO_INF_FIX_PERIOD = 1.0


// ---------------------------------------------------------------------------
// Non-sectored capture zones. Component list = stock on_appear ES minus the
// components that only the scatter loop needed (they are optional here),
// see capzone.das:178-191.
// ---------------------------------------------------------------------------
[es(tag=server, no_order, REQUIRE_NOT=(moveable_capzone, sectoredCapzone))]
def wto_inf_fix_capzone_nav_es(info : UpdateStageInfoAct;
                               eid : EntityId;
                               transform : float3x4;
                               capture_zone__name : string = "?";
                               active : bool = false;
                               sphere_zone__radius : float = 0.0;
                               capzone__approximateRadius : float = 0.0;
                               var capzone__hasNearestNavmeshPos : bool&;
                               var capzone__nearestNavmeshPos : float3&;
                               var capzone__insideNavmeshPositions : Point3List&;
                               var capzone__outsideNavmeshPositions : Point3List&)
  // already fixed (by stock, or by an earlier pass of this file) -> never touch again
  if capzone__hasNearestNavmeshPos
    return
  if info.dt <= 0.0
    return
  // once per WTO_INF_FIX_PERIOD: only the frame that crosses a bucket boundary passes
  if int(info.curTime / WTO_INF_FIX_PERIOD) == int((info.curTime - info.dt) / WTO_INF_FIX_PERIOD)
    return

  // capzone.das:97  basePos = transform[3]
  let basePos = transform[3]

  // capzone.das:110-111  (the stock "no navmesh polygon found" fallback)
  capzone__hasNearestNavmeshPos = true
  capzone__nearestNavmeshPos = basePos

  // capzone.das:91-92 + :170-173  both lists must be non-empty; the fallback
  // (and the stock guarantee) is the centre point itself.
  clear(capzone__insideNavmeshPositions)
  clear(capzone__outsideNavmeshPositions)
  push(capzone__insideNavmeshPositions, basePos)
  push(capzone__outsideNavmeshPositions, basePos)

  // capzone.das:303-305  what init_capzone_radius would have computed.
  // Because nearestNavmeshPos == transform[3], the correction term is 0.
  let r0 = sphere_zone__radius > 0.0 ? sphere_zone__radius : capzone__approximateRadius > 0.0 ? capzone__approximateRadius : 0.5 * min(length(transform[0]), length(transform[2]))
  let fixedMinRadius = max(0f, r0 - length(transform[3].xz - capzone__nearestNavmeshPos.xz))
  if has(eid, "capzone__minRadius")
    query(eid) <| $ [es] (var capzone__minRadius : float&)
      capzone__minRadius = fixedMinRadius

  print("[WTO_INF_FIX] capzone nav filled eid={uint(eid)} name={capture_zone__name} active={active ? 1 : 0} center={basePos} navPos={capzone__nearestNavmeshPos} in={length(capzone__insideNavmeshPositions)} out={length(capzone__outsideNavmeshPositions)} rad={r0} minR={fixedMinRadius} t={info.curTime}\n")


// ---------------------------------------------------------------------------
// Sectored capture zones (REQUIRE=capzoneSector, as capzone.das:238).
// capzone.das:259 recomputes capzone__approximateRadius from the sector polygon
// before initialising; that is pure math (no navmesh), so it is kept.
// The centre used as the navmesh point is transform[3], exactly as
// capzone.das:97 basePos = transform[3] does for both kinds of zone.
// ---------------------------------------------------------------------------
[es(tag=server, no_order, REQUIRE=capzoneSector)]
def wto_inf_fix_capzone_sector_nav_es(info : UpdateStageInfoAct;
                                      eid : EntityId;
                                      transform : float3x4;
                                      capzone_sector__points : Point2List;
                                      active : bool = false;
                                      var capzone__approximateRadius : float&;
                                      var capzone__hasNearestNavmeshPos : bool&;
                                      var capzone__nearestNavmeshPos : float3&;
                                      var capzone__insideNavmeshPositions : Point3List&;
                                      var capzone__outsideNavmeshPositions : Point3List&)
  if capzone__hasNearestNavmeshPos
    return
  if info.dt <= 0.0
    return
  if int(info.curTime / WTO_INF_FIX_PERIOD) == int((info.curTime - info.dt) / WTO_INF_FIX_PERIOD)
    return

  let basePos = transform[3]

  // capzone.das:232-236 sector_approximate_radius, inlined (it is `def private`
  // inside capzone.das, so it cannot be called from here).
  var radiusSq = 0.0
  for pt in capzone_sector__points
    radiusSq = max(radiusSq, distance_sq(pt, basePos.xz))
  let rad = sqrt(radiusSq)
  capzone__approximateRadius = rad

  capzone__hasNearestNavmeshPos = true
  capzone__nearestNavmeshPos = basePos

  clear(capzone__insideNavmeshPositions)
  clear(capzone__outsideNavmeshPositions)
  push(capzone__insideNavmeshPositions, basePos)
  push(capzone__outsideNavmeshPositions, basePos)

  let fixedMinRadius = max(0f, rad - length(transform[3].xz - capzone__nearestNavmeshPos.xz))
  if has(eid, "capzone__minRadius")
    query(eid) <| $ [es] (var capzone__minRadius : float&)
      capzone__minRadius = fixedMinRadius

  print("[WTO_INF_FIX] capzone sector nav filled eid={uint(eid)} active={active ? 1 : 0} center={basePos} navPos={capzone__nearestNavmeshPos} in={length(capzone__insideNavmeshPositions)} out={length(capzone__outsideNavmeshPositions)} rad={rad} minR={fixedMinRadius} t={info.curTime}\n")

// ===========================================================================
// RISKS (ordered)
// ---------------------------------------------------------------------------
// R1  compile risk: this file has never been through the das compiler. Every
//     symbol above is copied verbatim from a stock usage:
//       Query/ES form, tag=server, no_order  -> ai_squad_tactical_targets.das:9
//       REQUIRE_NOT=(a, b)                   -> capzone.das:177/210
//       Point3List / Point2List / push / clear / length -> capzone.das:91,151,170
//       has(eid, "comp")                      -> squad_member_es.das:48
//       query(eid) <| $ [es] (var c : T&)     -> capzone.das:301-302
//       info.curTime / info.dt                -> ai_squad_tactical_targets.das:23
//     If the file fails to compile it must be removed at once: a broken das in
//     game/infantry/es/ can poison the whole folder load.
// R2  semantics: zones are now reported as navigable even where the ground is
//     unreachable. Bots will path straight at the zone centre and may bump into
//     walls on some maps. This is strictly better than standing still, but it is
//     a behaviour change: watch for bots massing at one spot.
// R3  if a zone genuinely sits on a navmesh, stock would have produced 20/30
//     scattered points; we produce 1/1. AI picks the closest point, so it walks
//     to the centre instead of a random inside point. Acceptable, and it also
//     removes the capture-radius shrink (minRadius correction term = 0).
// R4  capzone__minRadius: not read by any stock das (grep: only capzone.das:302
//     writes it). It is set here only in case native code reads it; guarded by
//     has() so a template without the component is not broken.
// R5  if the stock on_appear ES ever does run (pathfinder becomes available in
//     some other build), it runs first and we skip because hasNearestNavmeshPos
//     is already true. No fight either way.
// R6  police_capture_zone had radius 0 in the observed match, so r0 falls back
//     to 0.5*min(|m0|,|m2|). Fine, it only feeds the unused minRadius.
//
// HOW TO VERIFY FROM THE LOG
// ---------------------------------------------------------------------------
// 1) grep WTO_INF_FIX <clog>  -> one line per capzone, e.g.
//      [WTO_INF_FIX] capzone nav filled eid=... name=workshop active=1
//                    center=(..) navPos=(..) in=1 out=1 rad=34.7 minR=34.7 t=..
//    in=1 out=1 and navPos == center are the expected values.
// 2) the probe must then print  ZONE ... navPos=1 in=1 out=1  (was navPos=0
//    in=0 out=0 for 201/201 samples before the fix).
// 3) behaviour: squad leaders start moving; probe SOL lines show regroup=1
//    (non-zero) instead of 0.
// 4) no WTO_INF_FIX line at all and no script error => the ES did not match
//    (R2/R5 above): check that the map really has capture zones.
// ===========================================================================