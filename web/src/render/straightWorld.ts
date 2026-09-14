import type { ShadowGenerator, Scene, UniversalCamera } from "@babylonjs/core";
import { Track } from "./track";
import type { World, WorldPose } from "./world";

/**
 * Die endlose Gerade als World - eine duenne Huelle um das unveraenderte
 * render/track.ts.
 *
 * Sie bleibt ausdruecklich erhalten: sie ist der Aufbau, gegen den
 * docs/perf.md gemessen hat, und damit der Vergleichspunkt fuer jede
 * Aussage ueber die Kosten einer echten Strecke.
 */
export class StraightWorld implements World {
  readonly name = "gerade";
  readonly lapLengthM = null;
  readonly yawRateDegPerS = 0;
  readonly pose: WorldPose = { x: 0, z: 0, headingRad: 0 };

  private constructor(
    private readonly track: Track,
    private readonly camera: UniversalCamera,
  ) {}

  static async create(
    scene: Scene,
    camera: UniversalCamera,
    shadowGenerator?: ShadowGenerator,
  ): Promise<StraightWorld> {
    return new StraightWorld(await Track.create(scene, shadowGenerator), camera);
  }

  update(distanceM: number): void {
    this.camera.position.z = distanceM;
    this.track.update(distanceM);
    this.pose.z = distanceM;
  }

  poseAt(distanceM: number, out?: WorldPose): WorldPose {
    const target = out ?? { x: 0, z: 0, headingRad: 0 };
    target.x = 0;
    target.z = distanceM;
    target.headingRad = 0;
    return target;
  }

  dispose(): void {
    // Track haelt nur Szenen-Knoten; die Szene raeumt beim Entsorgen auf.
  }
}
