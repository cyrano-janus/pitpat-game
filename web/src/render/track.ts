import {
  type AssetContainer,
  Color3,
  MeshBuilder,
  PBRMaterial,
  PointLight,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import { loadTrackAssets, type TrackAssets } from "./assets";

/**
 * Endlose Strecke aus recycelten Segmenten (M2, docs/PLAN.md §5/§9).
 * M3 (Out-4-Blood-Look, §2): nasse Fahrbahn per PBR, wenige farbige
 * Punktlichter statt Kunstumfang. M5-Asset-Durchgang: Laternenmasten und
 * Strassenrand-Requisiten sind jetzt echte CC0-Modelle (Kenney.nl City Kit
 * Roads) statt Box-Platzhalter - siehe render/assets.ts.
 */
const SEGMENT_LENGTH = 20;
const SEGMENT_COUNT = 8; // 160 m vorbereitet - reicht bei 12 km/h fuer ~48s Vorlauf
const LANE_WIDTH = 6;
const BEHIND_MARGIN = SEGMENT_LENGTH;

// Nur 3 farbige Punktlichter insgesamt (nicht pro Segment!) - haelt sich an
// das in docs/perf.md gemessene, funktionierende Lichtbudget. Sie sitzen auf
// ausgewaehlten Segmenten und wandern automatisch mit, wenn das Segment
// recycelt wird (Licht ist Kind-Node des Segment-Roots).
// Die Kenney-Modelle sind in ihrem eigenen kleinen Kit-Raster exportiert
// (Laterne z. B. nur 0.675 Einheiten hoch) statt 1 Einheit = 1 Meter.
// Einheitlicher Skalierungsfaktor, kalibriert auf eine ~3m hohe Strassen-
// laterne relativ zur 1.7m-Augenhoehe der Kamera.
const PROP_SCALE = 4.5;

const LIT_SEGMENT_INDICES = [1, 4, 6];
const MOOD_COLORS: Color3[] = [
  new Color3(1, 0.25, 0.2), // Notbeleuchtung/rot
  new Color3(0.2, 0.6, 1), // Neonreste/cyan
  new Color3(0.3, 1, 0.4), // Tonnenfeuer/gruen (Platzhalter fuers Auge)
];

export class Track {
  private readonly segments: TransformNode[] = [];

  private constructor(private readonly scene: Scene) {}

  /** Asynchron, weil die Requisiten als glTF nachgeladen werden (assets.ts). */
  static async create(scene: Scene, shadowGenerator?: ShadowGenerator): Promise<Track> {
    const track = new Track(scene);
    const assets = await loadTrackAssets(scene);
    track.build(assets, shadowGenerator);
    return track;
  }

  private build(assets: TrackAssets, shadowGenerator?: ShadowGenerator): void {
    const groundMaterial = this.createGroundMaterial();

    const markerMaterial = new StandardMaterial("trackMarkerMat", this.scene);
    markerMaterial.diffuseColor = new Color3(0.6, 0.6, 0.6);
    markerMaterial.specularColor = Color3.Black();

    const clutterAssets = [assets.dumpster, assets.constructionBarrier, assets.constructionCone];

    for (let i = 0; i < SEGMENT_COUNT; i++) {
      const root = new TransformNode(`segment-${i}`, this.scene);
      root.position.z = i * SEGMENT_LENGTH;

      const ground = MeshBuilder.CreateGround(
        `segment-ground-${i}`,
        { width: LANE_WIDTH, height: SEGMENT_LENGTH },
        this.scene,
      );
      ground.position.z = SEGMENT_LENGTH / 2;
      ground.parent = root;
      ground.material = groundMaterial;
      ground.receiveShadows = true;

      // Quermarkierung am Segmentanfang - macht Bewegung sichtbar.
      const marker = MeshBuilder.CreateBox(
        `segment-marker-${i}`,
        { width: LANE_WIDTH, height: 0.05, depth: 0.3 },
        this.scene,
      );
      marker.position.y = 0.03;
      marker.parent = root;
      marker.material = markerMaterial;

      // Echte Laternenmasten links/rechts (abwechselnd curved/square fuer
      // Abwechslung), statt der fruehen Box-Platzhalter.
      const lightAsset = i % 2 === 0 ? assets.lightCurved : assets.lightSquare;
      for (const side of [-1, 1]) {
        this.instantiate(
          lightAsset,
          root,
          new Vector3(side * (LANE_WIDTH / 2 + 0.8), 0, SEGMENT_LENGTH / 2),
          side > 0 ? 0 : Math.PI,
          shadowGenerator,
        );
      }

      // Gelegentliches Strassenrand-Requisit fuer Abwechslung.
      const clutter = clutterAssets[i % clutterAssets.length];
      this.instantiate(
        clutter,
        root,
        new Vector3((i % 2 === 0 ? -1 : 1) * (LANE_WIDTH / 2 + 1.4), 0, SEGMENT_LENGTH / 4),
        (i * 37) % (Math.PI * 2), // deterministisch statt Math.random() - Segmente sehen bei jedem Neuladen gleich aus
        shadowGenerator,
      );

      const litIndex = LIT_SEGMENT_INDICES.indexOf(i);
      if (litIndex !== -1) {
        this.addMoodLight(root, MOOD_COLORS[litIndex % MOOD_COLORS.length]);
      }

      this.buildBuildingRow(assets.buildings, root, i);

      this.segments.push(root);
    }

    // Elektromasten als Hintergrund-Silhouette, seltener als die Laternen.
    for (let i = 0; i < SEGMENT_COUNT; i += 2) {
      this.instantiate(
        assets.electricityPole,
        this.segments[i],
        new Vector3(-(LANE_WIDTH / 2 + 3), 0, SEGMENT_LENGTH / 2),
        0,
        undefined,
      );
    }
  }

  /**
   * Kopfsteinpflaster als nahtlos kachelbare PBR-Textur (Poly Haven,
   * "Square Cobblestone", CC0, siehe docs/assets.md) statt Kit-Requisiten -
   * die waren, wie sich zeigte, keine freistehenden Bodenkacheln (siehe
   * dortige Erklaerung). Eine durchgehende Ebene pro Segment mit
   * wiederholter Textur vermeidet die sichtbaren Kanten, die beim
   * Aneinanderreihen einzelner Mesh-Kacheln entstanden.
   */
  private createGroundMaterial(): PBRMaterial {
    const base = "/assets/textures/square_cobblestone/";
    const uScale = LANE_WIDTH / 1.2; // Textur bildet ca. 1.2m reale Breite ab
    const vScale = SEGMENT_LENGTH / 1.2;

    const configureTiling = (texture: Texture): Texture => {
      texture.uScale = uScale;
      texture.vScale = vScale;
      return texture;
    };

    const material = new PBRMaterial("trackGroundMat", this.scene);
    material.albedoTexture = configureTiling(new Texture(`${base}diffuse_1k.jpg`, this.scene));
    material.bumpTexture = configureTiling(new Texture(`${base}normal_1k.jpg`, this.scene));
    material.metallicTexture = configureTiling(new Texture(`${base}arm_1k.jpg`, this.scene));
    material.useAmbientOcclusionFromMetallicTextureRed = true;
    material.useRoughnessFromMetallicTextureGreen = true;
    material.useMetallnessFromMetallicTextureBlue = true;
    material.metallic = 0; // kein Metall, nur die Textur-Details nutzen
    material.roughness = 0.6; // dezent nasser Glanz obendrauf, siehe docs/PLAN.md §2
    return material;
  }

  /**
   * Häuserzeile als Fassaden-Backdrop hinter den Straßenrequisiten (Kenney
   * "City Kit Commercial", CC0, siehe docs/assets.md) — generischer
   * Stadt-Look. Diese Datei ist die Strecke OHNE Geodaten; Strecken mit
   * echtem Grundriss bauen ihre Gebäude aus OSM-Umrissen (docs/geodata.md).
   * Weiter hinten und ohne Schattenwurf, da nur Hintergrund-Silhouette im
   * Nebel.
   */
  private buildBuildingRow(buildings: AssetContainer[], parent: TransformNode, segmentIndex: number): void {
    const buildingWidth = 0.5 * PROP_SCALE;
    const count = Math.floor(SEGMENT_LENGTH / buildingWidth);
    for (const side of [-1, 1]) {
      for (let n = 0; n < count; n++) {
        const variantIndex = (segmentIndex * 7 + n * 3 + (side > 0 ? 1 : 0)) % buildings.length;
        const z = n * buildingWidth + buildingWidth / 2;
        this.instantiate(
          buildings[variantIndex],
          parent,
          new Vector3(side * (LANE_WIDTH / 2 + 8), 0, z),
          side > 0 ? Math.PI : 0,
          undefined,
        );
      }
    }
  }

  private instantiate(
    asset: AssetContainer,
    parent: TransformNode,
    localPosition: Vector3,
    rotationY: number,
    shadowGenerator: ShadowGenerator | undefined,
  ): void {
    const entries = asset.instantiateModelsToScene();
    const root = entries.rootNodes[0] as TransformNode;
    root.parent = parent;
    root.position.copyFrom(localPosition);
    root.rotation.y = rotationY;
    root.scaling.setAll(PROP_SCALE);
    if (shadowGenerator) {
      for (const mesh of root.getChildMeshes(false)) {
        shadowGenerator.addShadowCaster(mesh);
      }
    }
  }

  private addMoodLight(parent: TransformNode, color: Color3): void {
    const light = new PointLight(`mood-${parent.name}`, new Vector3(0, 2.2, SEGMENT_LENGTH / 2), this.scene);
    light.parent = parent;
    light.diffuse = color;
    light.intensity = 0.7;
    light.range = 14;

    // Kleine emissive Quelle, die GlowLayer aufgreift (siehe gameScene.ts).
    const fixtureMaterial = new StandardMaterial(`fixture-${parent.name}`, this.scene);
    fixtureMaterial.emissiveColor = color;
    fixtureMaterial.disableLighting = true;

    const fixture = MeshBuilder.CreateSphere(`fixture-mesh-${parent.name}`, { diameter: 0.25 }, this.scene);
    fixture.position.copyFrom(light.position);
    fixture.parent = parent;
    fixture.material = fixtureMaterial;
  }

  /** Einmal pro Frame mit der aktuellen Spielerdistanz (Meter) aufrufen. */
  update(playerDistanceM: number): void {
    for (const segment of this.segments) {
      const segmentEndZ = segment.position.z + SEGMENT_LENGTH;
      if (segmentEndZ < playerDistanceM - BEHIND_MARGIN) {
        const maxZ = Math.max(...this.segments.map((s) => s.position.z));
        segment.position.z = maxZ + SEGMENT_LENGTH;
      }
    }
  }
}
