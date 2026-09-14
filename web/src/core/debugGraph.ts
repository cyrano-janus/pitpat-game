/**
 * Live-Graph fuer rohe vs. geglaettete Geschwindigkeit - Debug-Overlay aus
 * M1 (docs/PLAN.md, Meilenstein-Tabelle §9). Reiner 2D-Canvas, kein Overhead
 * fuer die Babylon-Szene.
 */
export class DebugGraph {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly rawHistory: number[] = [];
  private readonly smoothedHistory: number[] = [];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly maxSamples = 150,
    private readonly maxKmh = 12,
  ) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D-Kontext nicht verfuegbar");
    this.ctx = ctx;
  }

  push(rawKmh: number, smoothedKmh: number): void {
    this.rawHistory.push(rawKmh);
    this.smoothedHistory.push(smoothedKmh);
    if (this.rawHistory.length > this.maxSamples) this.rawHistory.shift();
    if (this.smoothedHistory.length > this.maxSamples) this.smoothedHistory.shift();
  }

  draw(): void {
    const { ctx, canvas } = this;
    const w = canvas.width;
    const h = canvas.height;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "rgba(0, 0, 0, 0.5)";
    ctx.fillRect(0, 0, w, h);

    this.drawLine(this.rawHistory, "#ff5555", w, h);
    this.drawLine(this.smoothedHistory, "#55ff88", w, h);
  }

  private drawLine(history: number[], color: string, w: number, h: number): void {
    if (history.length < 2) return;
    const { ctx } = this;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    history.forEach((value, i) => {
      const x = (i / (this.maxSamples - 1)) * w;
      const y = h - (Math.min(value, this.maxKmh) / this.maxKmh) * h;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }
}
