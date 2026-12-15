// src/game/rendering/IsoRenderer.ts
import { mat4, vec2, vec3 } from 'gl-matrix'; // à ajouter dans deps
import { GameState, CameraTarget, GamePhase } from '../types';
import { departments } from '../config';
import { TextureAtlas } from './TextureAtlas';
import { Sprite } from './Sprite';
import { TileMap } from './TileMap';
import { ParticleSystem } from './ParticleSystem';
import { PostProcessing } from './PostProcessing';

const TILE_W = 64;
const TILE_H = 32;
const TILE_DEPTH = 16;

export class IsoRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | CanvasRenderingContext2D;
  private useWebGL2: boolean;
  
  // WebGL2 resources
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private vertexBuffer: WebGLBuffer | null = null;
  private indexBuffer: WebGLBuffer | null = null;
  private uniformLocations: Map<string, WebGLUniformLocation> = new Map();
  
  // Scene
  private tileMap: TileMap;
  private sprites: Map<string, Sprite> = new Map();
  private particleSystem: ParticleSystem;
  private postProcessing: PostProcessing;
  private textureAtlas: TextureAtlas;
  
  // Camera
  private cameraX = 0;
  private cameraY = 0;
  private cameraZ = 0;
  private targetCameraX = 0;
  private targetCameraY = 0;
  private targetZoom = 1;
  private currentZoom = 1;
  private zoomSpeed = 0.15;
  private cameraSpeed = 0.12;
  
  // Animation
  private lastFrameTime = 0;
  private floatTexts: FloatText[] = [];
  private overlays: OverlayType = 'none';
  
  // Zones cliquables (pour UI)
  private interactiveZones: InteractiveZone[] = [];
  
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.initContext();
    this.tileMap = new TileMap(this.gl, this.useWebGL2);
    this.particleSystem = new ParticleSystem(this.gl, this.useWebGL2);
    this.postProcessing = new PostProcessing(this.gl, this.useWebGL2);
    this.textureAtlas = new TextureAtlas(this.gl, this.useWebGL2);
    this.resize();
    this.setupInteraction();
  }

  private initContext(): void {
    // Essaie WebGL2 d'abord
    const gl = this.canvas.getContext('webgl2', {
      alpha: false,
      antialias: true,
      depth: true,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance'
    });
    
    if (gl) {
      this.gl = gl;
      this.useWebGL2 = true;
      this.initWebGL2();
    } else {
      // Fallback Canvas2D
      const ctx = this.canvas.getContext('2d', { alpha: false, desynchronized: true });
      if (!ctx) throw new Error('Impossible de créer le contexte de rendu');
      this.gl = ctx;
      this.useWebGL2 = false;
      this.initCanvas2D();
    }
  }

  private initWebGL2(): void {
    const gl = this.gl as WebGL2RenderingContext;
    
    // Vertex shader
    const vsSource = `#version 300 es
      precision highp float;
      in vec2 a_position;
      in vec2 a_texCoord;
      in float a_tileId;
      in vec4 a_color;
      
      uniform mat4 u_projection;
      uniform mat4 u_view;
      uniform vec2 u_atlasSize;
      uniform float u_time;
      
      out vec2 v_texCoord;
      out vec4 v_color;
      out float v_tileId;
      
      void main() {
        vec4 worldPos = u_view * vec4(a_position, 0.0, 1.0);
        gl_Position = u_projection * worldPos;
        v_texCoord = a_texCoord;
        v_color = a_color;
        v_tileId = a_tileId;
      }
    `;
    
    // Fragment shader
    const fsSource = `#version 300 es
      precision highp float;
      in vec2 v_texCoord;
      in vec4 v_color;
      in float v_tileId;
      
      uniform sampler2D u_texture;
      uniform vec2 u_atlasSize;
      uniform float u_time;
      uniform int u_overlayMode; // 0=none, 1=lighting, 2=thermal
      
      out vec4 fragColor;
      
      void main() {
        vec4 texColor = texture(u_texture, v_texCoord) * v_color;
        
        if (u_overlayMode == 1) {
          // Lighting overlay
          float brightness = (texColor.r + texColor.g + texColor.b) / 3.0;
          fragColor = vec4(vec3(brightness) * vec3(1.0, 0.95, 0.8), texColor.a);
        } else if (u_overlayMode == 2) {
          // Thermal overlay
          float temp = texColor.r * 0.6 + texColor.g * 0.3 + texColor.b * 0.1;
          fragColor = vec4(
            smoothstep(0.3, 0.7, temp),
            smoothstep(0.2, 0.5, temp),
            1.0 - smoothstep(0.4, 0.8, temp),
            texColor.a
          );
        } else {
          fragColor = texColor;
        }
        
        // Gamma correction
        fragColor.rgb = pow(fragColor.rgb, vec3(1.0/2.2));
      }
    `;
    
    this.program = this.createProgram(gl, vsSource, fsSource);
    this.setupBuffers(gl);
    this.cacheUniformLocations(gl);
  }

  private createProgram(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
    const vertexShader = this.compileShader(gl, gl.VERTEX_SHADER, vs);
    const fragmentShader = this.compileShader(gl, gl.FRAGMENT_SHADER, fs);
    const program = gl.createProgram()!;
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_PROGRAM)) {
      throw new Error('Erreur lien shader: ' + gl.getProgramInfoLog(program));
    }
    return program;
  }

  private compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error('Erreur compilation shader: ' + gl.getShaderInfoLog(shader));
    }
    return shader;
  }

  private setupBuffers(gl: WebGL2RenderingContext): void {
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    
    // Géométrie tuile isométrique (losange)
    const vertices = new Float32Array([
      // x, y, u, v, tileId, r, g, b, a
      -TILE_W/2, 0, 0, 0, 0, 1, 1, 1, 1,
      0, -TILE_H/2, 1, 0, 0, 1, 1, 1, 1,
      TILE_W/2, 0, 1, 1, 0, 1, 1, 1, 1,
      0, TILE_H/2, 0, 1, 0, 1, 1, 1, 1,
    ]);
    
    this.vertexBuffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    
    const stride = 9 * 4;
    gl.enableVertexAttribArray(0); // position
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1); // texCoord
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 8);
    gl.enableVertexAttribArray(2); // tileId
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, stride, 16);
    gl.enableVertexAttribArray(3); // color
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, stride, 20);
    
    const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
    this.indexBuffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    
    gl.bindVertexArray(null);
  }

  private cacheUniformLocations(gl: WebGL2RenderingContext): void {
    if (!this.program) return;
    const uniforms = ['u_projection', 'u_view', 'u_texture', 'u_atlasSize', 'u_time', 'u_overlayMode'];
    uniforms.forEach(name => {
      const loc = gl.getUniformLocation(this.program!, name);
      if (loc) this.uniformLocations.set(name, loc);
    });
  }

  private initCanvas2D(): void {
    // Configuration Canvas2D pour rendu isométrique
    const ctx = this.gl as CanvasRenderingContext2D;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
  }

  // --- Chargement Assets ---

  async loadAssets(): Promise<void> {
    await this.textureAtlas.load([
      { id: 'tiles', url: '/assets/atlas/tiles.webp', cols: 16, rows: 16 },
      { id: 'entities', url: '/assets/atlas/entities.webp', cols: 8, rows: 8 },
      { id: 'ui', url: '/assets/atlas/ui.webp', cols: 16, rows: 8 },
      { id: 'particles', url: '/assets/atlas/particles.webp', cols: 8, rows: 8 }
    ]);
    
    // Charger sprites employés depuis les portraits
    await this.loadEmployeePortraits();
  }

  private async loadEmployeePortraits(): Promise<void> {
    // Les portraits sont chargés à la demande par l'UI
    // Ici on précharge juste les placeholders
  }

  // --- Boucle de Rendu ---

  render(dt: number, state: GameState): void {
    this.updateCamera(dt);
    this.updateFloatTexts(dt);
    this.particleSystem.update(dt);
    
    if (this.useWebGL2) {
      this.renderWebGL2(state);
    } else {
      this.renderCanvas2D(state);
    }
    
    // Post-processing
    if (this.useWebGL2 && (state.ui.overlayLighting || state.ui.overlayThermal)) {
      this.postProcessing.render(this.overlays);
    }
  }

  private updateCamera(dt: number): void {
    // Lerp camera position
    this.cameraX += (this.targetCameraX - this.cameraX) * this.cameraSpeed;
    this.cameraY += (this.targetCameraY - this.cameraY) * this.cameraSpeed;
    this.currentZoom += (this.targetZoom - this.currentZoom) * this.zoomSpeed;
  }

  private updateFloatTexts(dt: number): void {
    this.floatTexts = this.floatTexts.filter(ft => {
      ft.life -= dt;
      ft.y -= dt * 30;
      ft.alpha = Math.max(0, ft.life / ft.maxLife);
      return ft.life > 0;
    });
  }

  private renderWebGL2(state: GameState): void {
    const gl = this.gl as WebGL2RenderingContext;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0.05, 0.1, 0.2, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST);
    
    if (!this.program) return;
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    
    // Matrices
    const projection = mat4.create();
    mat4.ortho(projection, 
      -this.canvas.width / 2 / this.currentZoom, this.canvas.width / 2 / this.currentZoom,
      -this.canvas.height / 2 / this.currentZoom, this.canvas.height / 2 / this.currentZoom,
      -1000, 1000
    );
    
    const view = mat4.create();
    mat4.translate(view, view, [-this.cameraX, -this.cameraY, 0]);
    mat4.scale(view, view, [this.currentZoom, this.currentZoom, 1]);
    
    gl.uniformMatrix4fv(this.uniformLocations.get('u_projection')!, false, projection);
    gl.uniformMatrix4fv(this.uniformLocations.get('u_view')!, false, view);
    gl.uniform2f(this.uniformLocations.get('u_atlasSize')!, this.textureAtlas.width, this.textureAtlas.height);
    gl.uniform1f(this.uniformLocations.get('u_time')!, performance.now() / 1000);
    gl.uniform1i(this.uniformLocations.get('u_overlayMode')!, 
      state.ui.overlayLighting ? 1 : (state.ui.overlayThermal ? 2 : 0)
    );
    
    // Bind texture atlas
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.textureAtlas.texture);
    gl.uniform1i(this.uniformLocations.get('u_texture')!, 0);
    
    // Rendu TileMap
    this.tileMap.render(gl, this.program, this.uniformLocations);
    
    // Rendu Sprites (employés, clients, etc.)
    this.renderSprites(gl);
    
    // Particules
    this.particleSystem.render(gl, projection, view);
    
    // Float texts (rendu via Canvas2D overlay pour simplicité)
    this.renderFloatTextsCanvas2D();
    
    gl.bindVertexArray(null);
  }

  private renderCanvas2D(state: GameState): void {
    const ctx = this.gl as CanvasRenderingContext2D;
    ctx.save();
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    
    // Transform isométrique
    ctx.translate(this.canvas.width / 2, this.canvas.height / 2);
    ctx.scale(this.currentZoom, this.currentZoom);
    ctx.translate(-this.cameraX, -this.cameraY);
    
    // Rendu tuiles
    this.tileMap.renderCanvas2D(ctx, this.textureAtlas);
    
    // Sprites
    this.renderSpritesCanvas2D(ctx);
    
    // Particules
    this.particleSystem.renderCanvas2D(ctx);
    
    // Float texts
    this.renderFloatTextsCanvas2D(ctx);
    
    ctx.restore();
  }

  private renderSprites(gl: WebGL2RenderingContext): void {
    // Instanced rendering pour les sprites
    // Implementation simplifiée ici
  }

  private renderSpritesCanvas2D(ctx: CanvasRenderingContext2D): void {
    this.sprites.forEach(sprite => {
      if (!sprite.visible) return;
      const screenPos = this.worldToScreen(sprite.x, sprite.y, sprite.z);
      ctx.drawImage(
        sprite.texture,
        sprite.frameX * sprite.frameW, sprite.frameY * sprite.frameH,
        sprite.frameW, sprite.frameH,
        screenPos.x - sprite.frameW/2, screenPos.y - sprite.frameH,
        sprite.frameW * sprite.scale, sprite.frameH * sprite.scale
      );
    });
  }

  private renderFloatTextsCanvas2D(ctx?: CanvasRenderingContext2D): void {
    const targetCtx = ctx || (document.getElementById('floatTextOverlay') as HTMLCanvasElement)?.getContext('2d');
    if (!targetCtx) return;
    
    this.floatTexts.forEach(ft => {
      targetCtx.save();
      targetCtx.globalAlpha = ft.alpha;
      targetCtx.font = 'bold 14px "Segoe UI", sans-serif';
      targetCtx.fillStyle = ft.color;
      targetCtx.strokeStyle = '#000';
      targetCtx.lineWidth = 3;
      targetCtx.textAlign = 'center';
      targetCtx.strokeText(ft.text, ft.x, ft.y);
      targetCtx.fillText(ft.text, ft.x, ft.y);
      targetCtx.restore();
    });
  }

  // --- Camera Control ---

  focusCamera(target: CameraTarget, animate = true): void {
    const positions: Record<CameraTarget, {x: number, y: number, zoom: number}> = {
      magasin: { x: 0, y: 0, zoom: 1.0 },
      parking: { x: -400, y: -300, zoom: 1.2 },
      reserve: { x: 500, y: 200, zoom: 1.1 },
      drive: { x: -300, y: 400, zoom: 1.1 },
      employes: { x: 200, y: -200, zoom: 1.0 },
      global: { x: 0, y: 0, zoom: 0.6 }
    };
    
    const pos = positions[target];
    if (animate) {
      this.targetCameraX = pos.x;
      this.targetCameraY = pos.y;
      this.targetZoom = pos.zoom;
    } else {
      this.cameraX = this.targetCameraX = pos.x;
      this.cameraY = this.targetCameraY = pos.y;
      this.currentZoom = this.targetZoom = pos.zoom;
    }
  }

  zoomBy(factor: number): void {
    this.targetZoom = Math.max(0.4, Math.min(2.5, this.targetZoom * factor));
  }

  resetCamera(): void {
    this.focusCamera('magasin', false);
  }

  // --- Coordonnées ---

  worldToScreen(wx: number, wy: number, wz = 0): {x: number, y: number} {
    const isoX = (wx - wy) * (TILE_W / 2);
    const isoY = (wx + wy) * (TILE_H / 2) - wz * TILE_DEPTH;
    return {
      x: isoX + this.canvas.width / 2,
      y: isoY + this.canvas.height / 2
    };
  }

  screenToWorld(sx: number, sy: number): {x: number, y: number} {
    const cx = sx - this.canvas.width / 2;
    const cy = sy - this.canvas.height / 2;
    const wx = (cx / (TILE_W / 2) + cy / (TILE_H / 2)) / 2;
    const wy = (cy / (TILE_H / 2) - cx / (TILE_W / 2)) / 2;
    return { x: wx, y: wy };
  }

  // --- Interaction ---

  private setupInteraction(): void {
    let isDragging = false;
    let lastX = 0, lastY = 0;
    
    this.canvas.addEventListener('pointerdown', (e) => {
      isDragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      this.canvas.setPointerCapture(e.pointerId);
    });
    
    this.canvas.addEventListener('pointermove', (e) => {
      if (!isDragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      this.targetCameraX -= dx / this.currentZoom;
      this.targetCameraY -= dy / this.currentZoom;
      lastX = e.clientX;
      lastY = e.clientY;
    });
    
    this.canvas.addEventListener('pointerup', (e) => {
      isDragging = false;
      this.canvas.releasePointerCapture(e.pointerId);
    });
    
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = e.deltaY > 0 ? 0.9 : 1.1;
      this.zoomBy(factor);
    }, { passive: false });
    
    // Double-tap pour reset
    let lastTap = 0;
    this.canvas.addEventListener('click', (e) => {
      const now = Date.now();
      if (now - lastTap < 300) {
        this.resetCamera();
      }
      lastTap = now;
    });
  }

  // --- Float Texts ---

  spawnFloatText(zone: string, text: string, color: string): void {
    // Trouver position approximative de la zone
    const zonePositions: Record<string, {x: number, y: number}> = {
      caisses: { x: 100, y: 200 },
      drive: { x: -300, y: 400 },
      reserve: { x: 500, y: 200 },
      parking: { x: -400, y: -300 },
      default: { x: 0, y: 0 }
    };
    
    const pos = zonePositions[zone] || zonePositions.default;
    const screenPos = this.worldToScreen(pos.x, pos.y);
    
    this.floatTexts.push({
      x: screenPos.x + (Math.random() - 0.5) * 40,
      y: screenPos.y + (Math.random() - 0.5) * 20,
      text,
      color,
      life: 2.0,
      maxLife: 2.0,
      alpha: 1
    });
  }

  // --- Overlays ---

  setOverlay(type: OverlayType): void {
    this.overlays = type;
  }

  // --- Resize ---

  resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    this.canvas.width = rect.width * dpr;
    this.canvas.height = rect.height * dpr;
    this.canvas.style.width = rect.width + 'px';
    this.canvas.style.height = rect.height + 'px';
    
    if (this.useWebGL2) {
      (this.gl as WebGL2RenderingContext).viewport(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  // --- Cleanup ---

  destroy(): void {
    if (this.useWebGL2) {
      const gl = this.gl as WebGL2RenderingContext;
      gl.deleteProgram(this.program!);
      gl.deleteBuffer(this.vertexBuffer!);
      gl.deleteBuffer(this.indexBuffer!);
      gl.deleteVertexArray(this.vao!);
      this.textureAtlas.destroy();
      this.particleSystem.destroy();
      this.postProcessing.destroy();
    }
  }
}

// Types locaux
interface FloatText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  alpha: number;
}

type OverlayType = 'none' | 'lighting' | 'thermal';

interface InteractiveZone {
  id: string;
  name: string;
  cat: string;
  bounds: { x: number, y: number, w: number, h: number };
  callback: () => void;
}
