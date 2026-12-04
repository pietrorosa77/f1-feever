import type { ViewRect } from './trackView';

/**
 * Cache for the static part of the world (ground, road, kerbs, barriers).
 *
 * Re-rasterising those large vector paths every frame is what made the game slow, so they are painted once
 * into tiles of one texture atlas and drawn as plain image blits afterwards. Tiles are built on demand
 * and, within a small per-frame time budget, ahead of the camera so the player never sees them appear.
 *
 * Every atlas slot holds INNER device pixels of world plus an APRON of real neighbouring content, so the
 * blits can overlap by a pixel and never leave seams between tiles.
 */
const SLOT = 512;
const APRON = 4;
export const TILE_INNER = SLOT - 2 * APRON;
// A 4096 x 4096 canvas is slow to draw from (browsers stop GPU-accelerating canvases that large), so the
// atlas is split in several 4096 x 2048 canvases.
const ATLAS_COLS = 8;
const ATLAS_ROWS = 4;
const PER_ATLAS = ATLAS_COLS * ATLAS_ROWS;
/** One viewport shows at most this many tiles, which leaves room in the atlas to prefetch. */
const MAX_VISIBLE = 40;
/** Share of the atlas that the tiles on screen may fill; the rest is for tiles built ahead of need. */
const VISIBLE_SHARE = 0.75;
const MIN_PPU = 0.75;

export type TilePainter = (ctx: CanvasRenderingContext2D, view: ViewRect, ppu: number) => void;

export interface TileLayout {
  /** Device pixels per world unit stored in the tiles. */
  ppu: number;
  /** Side of a tile in world units. */
  worldSize: number;
}

/**
 * Tile resolution: as close as possible to `wanted` (quantised so small window resizes do not rebuild
 * everything) while the tiles covering the largest possible view still fit the atlas with room to prefetch.
 */
export function chooseTileLayout(wanted: number, spanW: number, spanH: number, maxTiles = MAX_VISIBLE): TileLayout {
  let ppu = Math.max(MIN_PPU, Math.ceil(wanted * 8) / 8);
  for (;;) {
    const worldSize = TILE_INNER / ppu;
    const tiles = (Math.ceil(spanW / worldSize) + 1) * (Math.ceil(spanH / worldSize) + 1);
    if (tiles <= maxTiles || ppu <= MIN_PPU) return { ppu, worldSize };
    ppu = Math.max(MIN_PPU, ppu - 0.125);
  }
}

/** How many tiles each of `views` viewports may show at most, for an atlas holding `atlases` canvases. */
export function tilesPerView(views: number, atlases: number): number {
  return Math.max(1, Math.min(MAX_VISIBLE, Math.floor((PER_ATLAS * atlases * VISIBLE_SHARE) / Math.max(1, views))));
}

export interface TileRequest {
  /** Tile pixels per world unit the caller would like (the on-screen scale at the reference zoom). */
  ppu: number;
  /** World size of the largest view that can occur (most zoomed out). */
  spanW: number;
  spanH: number;
  /** Most tiles a single view may cover; lower when several viewports share the cache. Defaults to MAX_VISIBLE. */
  maxTiles?: number;
  /** Where the camera is heading, in world units, used to prefetch ahead. */
  lookX: number;
  lookY: number;
  /** Time the cache may spend building tiles ahead of need this frame. */
  budgetMs: number;
  /**
   * How many tiles may be built ahead of need per frame, on average (a fraction builds one every few frames).
   * Recording a tile takes a fraction of a millisecond, but the graphics card takes several to paint it, and that time
   * does not show in any timer, so a burst of tiles in one frame is a hitch however small `budgetMs` is. Counting the
   * tiles is what keeps the work even. Defaults to 1.
   */
  rate?: number;
  /** Most tiles that may be built in a frame because they are on screen right now; the rest wait for the next frame. Defaults to 4. */
  urgent?: number;
}

interface Tile {
  tx: number;
  ty: number;
  slot: number;
  used: number;
}

const key = (tx: number, ty: number): number => (tx + 2048) * 4096 + (ty + 2048);

/** Tiles that may be built on demand in one frame unless the request says otherwise. */
const DEFAULT_URGENT = 4;

export class TileCache {
  private atlases: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }[] = [];
  private unavailable = false;
  private readonly tiles = new Map<number, Tile>();
  private free: number[] = [];
  private ppu = 0;
  private worldSize = 1;
  private tick = 0;
  private readonly rect: ViewRect = { x0: 0, y0: 0, x1: 1, y1: 1 };
  private wanted: { tx: number; ty: number; d: number }[] = [];
  private readonly capacity: number;
  /** Tiles that may still be built ahead of need: earned each frame at the requested rate, and never more than a frame's worth. */
  private credit = 0;
  /** Tiles built this frame because they were on screen, and whether an empty cache is being filled in one go. */
  private urgentBuilt = 0;
  private fillingAll = false;

  /** Tiles painted during the last frame, and how many of those were built ahead of need (diagnostics). */
  built = 0;
  ahead = 0;

  /** `atlasCount` canvases of 32 tiles each: more of them when several viewports draw from one cache. */
  constructor(
    private readonly paint: TilePainter,
    private readonly atlasCount = 2,
  ) {
    this.capacity = PER_ATLAS * atlasCount;
  }

  get size(): number {
    return this.tiles.size;
  }

  dispose(): void {
    for (const a of this.atlases) {
      a.canvas.width = 0;
      a.canvas.height = 0;
    }
    this.atlases = [];
    this.tiles.clear();
  }

  private ready(): boolean {
    if (this.atlases.length) return true;
    if (this.unavailable) return false;
    try {
      for (let i = 0; i < this.atlasCount; i++) {
        const canvas = document.createElement('canvas');
        canvas.width = ATLAS_COLS * SLOT;
        canvas.height = ATLAS_ROWS * SLOT;
        // Browsers may drop a canvas' pixels when the GPU resets; start over when that happens.
        canvas.addEventListener('contextrestored', () => this.reset(this.ppu));
        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) throw new Error('no 2d context');
        this.atlases.push({ canvas, ctx });
      }
    } catch {
      this.dispose();
      this.unavailable = true;
    }
    return this.atlases.length > 0;
  }

  private reset(ppu: number): void {
    this.tiles.clear();
    this.free = Array.from({ length: this.capacity }, (_, i) => this.capacity - 1 - i);
    this.ppu = ppu;
    this.worldSize = TILE_INNER / ppu;
  }

  /**
   * Draws the cached tiles covering `view` into `ctx` (which must already have the world transform set).
   * Returns false when caching is unavailable, so the caller can paint directly instead.
   *
   * Several viewports can draw in the same frame: pass `newFrame = false` for every viewport after the first, so
   * the tiles one of them shows are never thrown out to make room for another's.
   */
  draw(ctx: CanvasRenderingContext2D, view: ViewRect, req: TileRequest, newFrame = true): boolean {
    if (!this.ready()) return false;
    const layout = chooseTileLayout(req.ppu, req.spanW, req.spanH, req.maxTiles);
    if (layout.ppu !== this.ppu) this.reset(layout.ppu);
    if (newFrame) {
      this.tick++;
      this.built = 0;
      this.ahead = 0;
      this.urgentBuilt = 0;
      this.credit = Math.min(Math.max(1, req.rate ?? 1), this.credit + (req.rate ?? 1));
      // An empty cache (the first picture of a race, or after a resize) has to be filled at once, or the world is blank.
      this.fillingAll = this.tiles.size === 0;
    }
    const urgent = req.urgent ?? DEFAULT_URGENT;

    const ws = this.worldSize;
    const tx0 = Math.floor(view.x0 / ws);
    const tx1 = Math.floor(view.x1 / ws);
    const ty0 = Math.floor(view.y0 / ws);
    const ty1 = Math.floor(view.y1 / ws);

    // Mark what is on screen first so building one tile can never evict another visible one.
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const t = this.tiles.get(key(tx, ty));
        if (t) t.used = this.tick;
      }
    }
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        let tile = this.tiles.get(key(tx, ty));
        if (!tile && (this.fillingAll || this.urgentBuilt < urgent)) {
          tile = this.create(tx, ty, this.tick) ?? undefined;
          this.urgentBuilt++;
        }
        if (tile) this.blit(ctx, tile);
      }
    }

    this.prefetch(view, req);
    return true;
  }

  /** Slot for a new tile: a free one, else the least recently used tile that is not needed right now. */
  private takeSlot(before: number): number {
    const slot = this.free.pop();
    if (slot !== undefined) return slot;
    let victim: Tile | null = null;
    for (const t of this.tiles.values()) {
      if (t.used < before && (!victim || t.used < victim.used)) victim = t;
    }
    if (!victim) return -1;
    this.tiles.delete(key(victim.tx, victim.ty));
    return victim.slot;
  }

  private create(tx: number, ty: number, stamp: number): Tile | null {
    // Visible tiles may evict anything not seen this frame; prefetching only evicts tiles that went stale.
    const slot = this.takeSlot(stamp === this.tick ? this.tick : this.tick - 30);
    if (slot < 0) return null;
    const tile: Tile = { tx, ty, slot, used: stamp };
    this.tiles.set(key(tx, ty), tile);
    this.build(tile);
    return tile;
  }

  private build(t: Tile): void {
    this.paintTile(t, this.paint);
    this.built++;
  }

  /** Paints into the slot of a tile, with the world transform of that tile and clipped to it (apron included). */
  private paintTile(t: Tile, paint: TilePainter): void {
    const atlas = this.atlases[(t.slot / PER_ATLAS) | 0]!;
    const a = atlas.ctx;
    const ppu = this.ppu;
    const ws = this.worldSize;
    const wx = t.tx * ws;
    const wy = t.ty * ws;
    const local = t.slot % PER_ATLAS;
    const sx = (local % ATLAS_COLS) * SLOT;
    const sy = Math.floor(local / ATLAS_COLS) * SLOT;
    const pad = APRON / ppu;
    this.rect.x0 = wx - pad;
    this.rect.y0 = wy - pad;
    this.rect.x1 = wx + ws + pad;
    this.rect.y1 = wy + ws + pad;
    a.save();
    a.beginPath();
    a.rect(sx, sy, SLOT, SLOT);
    a.clip();
    a.setTransform(ppu, 0, 0, ppu, sx + APRON - wx * ppu, sy + APRON - wy * ppu);
    paint(a, this.rect, ppu);
    a.restore();
  }

  /**
   * Paints `items` over the tiles that are already built and that they touch, so they become part of the ground and cost
   * nothing afterwards. Tiles that do not exist (yet) are left alone. `paint` is called once for each tile that has
   * something to show, with only the items that touch it, in a context whose transform maps world units.
   */
  stamp<T extends ViewRect>(items: readonly T[], paint: (ctx: CanvasRenderingContext2D, items: readonly T[]) => void): void {
    if (!this.atlases.length || this.ppu <= 0 || !items.length) return;
    const ws = this.worldSize;
    const pad = APRON / this.ppu;
    const groups = new Map<Tile, T[]>();
    for (const item of items) {
      const tx0 = Math.floor((item.x0 - pad) / ws);
      const tx1 = Math.floor((item.x1 + pad) / ws);
      const ty0 = Math.floor((item.y0 - pad) / ws);
      const ty1 = Math.floor((item.y1 + pad) / ws);
      for (let ty = ty0; ty <= ty1; ty++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          const tile = this.tiles.get(key(tx, ty));
          if (!tile) continue;
          const list = groups.get(tile);
          if (list) list.push(item);
          else groups.set(tile, [item]);
        }
      }
    }
    for (const [tile, list] of groups) this.paintTile(tile, (ctx) => paint(ctx, list));
  }

  private blit(ctx: CanvasRenderingContext2D, t: Tile): void {
    const ws = this.worldSize;
    const e = 1 / this.ppu;
    const local = t.slot % PER_ATLAS;
    const sx = (local % ATLAS_COLS) * SLOT + APRON - 1;
    const sy = Math.floor(local / ATLAS_COLS) * SLOT + APRON - 1;
    ctx.drawImage(this.atlases[(t.slot / PER_ATLAS) | 0]!.canvas, sx, sy, TILE_INNER + 2, TILE_INNER + 2, t.tx * ws - e, t.ty * ws - e, ws + 2 * e, ws + 2 * e);
  }

  /**
   * Builds the tiles the camera is about to need, nearest first, while the frame budget lasts. The region is the
   * largest view that can occur (so zooming out never exposes unbuilt tiles) pushed ahead in the direction of travel.
   */
  private prefetch(view: ViewRect, req: TileRequest): void {
    const start = performance.now();
    const ws = this.worldSize;
    const cx = (view.x0 + view.x1) / 2;
    const cy = (view.y0 + view.y1) / 2;
    const hw = req.spanW / 2;
    const hh = req.spanH / 2;
    const x0 = Math.floor((cx - hw + Math.min(0, req.lookX)) / ws);
    const x1 = Math.floor((cx + hw + Math.max(0, req.lookX)) / ws);
    const y0 = Math.floor((cy - hh + Math.min(0, req.lookY)) / ws);
    const y1 = Math.floor((cy + hh + Math.max(0, req.lookY)) / ws);
    const ax = cx + req.lookX * 0.5;
    const ay = cy + req.lookY * 0.5;

    const wanted = this.wanted;
    wanted.length = 0;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const t = this.tiles.get(key(tx, ty));
        if (t) {
          t.used = Math.max(t.used, this.tick - 0.5);
          continue;
        }
        const dx = (tx + 0.5) * ws - ax;
        const dy = (ty + 0.5) * ws - ay;
        wanted.push({ tx, ty, d: dx * dx + dy * dy });
      }
    }
    if (!wanted.length) return;
    wanted.sort((a, b) => a.d - b.d);
    for (const w of wanted) {
      if (this.credit < 1 || performance.now() - start >= req.budgetMs) break;
      if (!this.create(w.tx, w.ty, this.tick - 0.5)) break;
      this.credit -= 1;
      this.ahead++;
    }
  }
}
