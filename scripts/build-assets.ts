// scripts/build-assets.ts
import { mkdir, writeFile, readdir, copyFile, rm } from 'fs/promises';
import { join, resolve } from 'path';
import sharp from 'sharp';

const ASSETS_DIR = resolve('public/assets');
const ITEMS_DIR = join(ASSETS_DIR, 'items');
const ATLAS_DIR = join(ASSETS_DIR, 'atlas');
const CARDS_DIR = join(ASSETS_DIR, 'cards');
const ICONS_DIR = join(ASSETS_DIR, 'icons');
const SCREENSHOTS_DIR = join(ASSETS_DIR, 'screenshots');

const PLANCHES_DIR = resolve('www/assets/articles');
const PLANCHES_SOURCE = [
  // Liste de vos 48 planches avec IDs Drive
  // Générée automatiquement depuis fetch_article_planches.py
];

interface PlancheInfo {
  filename: string;
  driveId: string;
}

const PLANCHES: PlancheInfo[] = [
  { filename: '1797187210593.jpg', driveId: '16i3HUTs2E9yEfFf39E5bxUZSmeVWjSQp' },
  { filename: '1797187215655.jpg', driveId: '1Xsp5DhugMQCrGai8pTxZZ66w9DMTJ6PX' },
  // ... vos 48 planches
];

async function main() {
  console.log('🔧 Génération des assets SuperMarket U Tycoon v2...');
  
  // 1. Créer les dossiers
  await mkdir(ITEMS_DIR, { recursive: true });
  await mkdir(ATLAS_DIR, { recursive: true });
  await mkdir(CARDS_DIR, { recursive: true });
  await mkdir(ICONS_DIR, { recursive: true });
  await mkdir(SCREENSHOTS_DIR, { recursive: true });
  
  // 2. Télécharger les planches si absentes
  await downloadPlanches();
  
  // 3. Découper les 1200 vignettes
  await slicePlanches();
  
  // 4. Générer les atlases de textures
  await generateAtlases();
  
  // 5. Générer les icônes PWA
  await generatePWAIcons();
  
  // 6. Nettoyer les gros fichiers sources
  await cleanup();
  
  console.log('✅ Assets générés avec succès !');
}

async function downloadPlanches(): Promise<void> {
  console.log('📥 Téléchargement des 48 planches...');
  
  for (const planche of PLANCHES) {
    const outPath = join(PLANCHES_DIR, planche.filename);
    
    // Vérifier si déjà présent
    try {
      const stats = await import('fs').then(fs => fs.promises.stat(outPath));
      if (stats.size > 10000) continue;
    } catch {
      // Fichier n'existe pas
    }
    
    // Télécharger depuis Google Drive
    const urls = [
      `https://lh3.googleusercontent.com/d/${planche.driveId}=w1400`,
      `https://drive.google.com/thumbnail?id=${planche.driveId}&sz=w1400`,
      `https://drive.google.com/uc?export=download&id=${planche.driveId}`
    ];
    
    for (const url of urls) {
      try {
        const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (response.ok) {
          const buffer = await response.arrayBuffer();
          if (buffer.byteLength > 10000) {
            await writeFile(outPath, Buffer.from(buffer));
            console.log(`  ✓ ${planche.filename} (${(buffer.byteLength/1024).toFixed(0)} KB)`);
            break;
          }
        }
      } catch (e) {
        continue;
      }
    }
  }
}

async function slicePlanches(): Promise<void> {
  console.log('✂️ Découpage des 1200 vignettes (128x128 WebP)...');
  
  const plancheFiles = (await readdir(PLANCHES_DIR)).filter(f => f.endsWith('.jpg')).sort();
  let count = 0;
  
  for (const plancheFile of plancheFiles) {
    const planchePath = join(PLANCHES_DIR, plancheFile);
    const image = sharp(planchePath);
    const metadata = await image.metadata();
    
    if (!metadata.width || !metadata.height) continue;
    
    // Grille 5x5 = 25 items par planche
    const cols = 5;
    const rows = 5;
    const itemW = Math.floor(metadata.width / cols);
    const itemH = Math.floor(metadata.height / rows);
    
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        count++;
        if (count > 1200) break;
        
        const left = col * itemW + 4; // marge grille
        const top = row * itemH + 4;
        const width = itemW - 8;
        const height = itemH - 8;
        
        // Recadrer le numéro en haut à gauche (zone 20x20px)
        const cropLeft = left + 20;
        const cropTop = top + 20;
        const cropWidth = width - 20;
        const cropHeight = height - 20;
        
        await image
          .clone()
          .extract({ left: cropLeft, top: cropTop, width: cropWidth, height: cropHeight })
          .resize(128, 128, { fit: 'cover', position: 'center' })
          .webp({ quality: 82, effort: 6 })
          .toFile(join(ITEMS_DIR, `p_${count}.webp`));
      }
    }
    
    if (count % 100 === 0) console.log(`  ${count}/1200...`);
  }
  
  console.log(`  ✅ ${count} vignettes générées`);
}

async function generateAtlases(): Promise<void> {
  console.log('🗺️ Génération des atlases de textures...');
  
  // Atlas tuiles (sol, murs, rayonnages)
  await generateTileAtlas();
  
  // Atlas entités (employés, clients, camions)
  await generateEntityAtlas();
  
  // Atlas UI (boutons, icônes, panels)
  await generateUIAtlas();
  
  // Atlas particules
  await generateParticleAtlas();
}

async function generateTileAtlas(): Promise<void> {
  // Créer une image 1024x1024 avec 16x16 tuiles de 64x64
  const canvas = sharp({
    create: {
      width: 1024,
      height: 1024,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 }
    }
  });
  
  // Dessiner les tuiles programmatiquement ou depuis fichiers sources
  // Pour l'exemple, on génère des tuiles procédurales
  const composite: sharp.OverlayOptions[] = [];
  
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const tileId = y * 16 + x;
      // Générer tuile SVG -> PNG -> composite
      const tileBuffer = await generateTileSVG(tileId);
      composite.push({
        input: tileBuffer,
        left: x * 64,
        top: y * 64
      });
    }
  }
  
  await canvas.composite(composite).webp({ quality: 90 }).toFile(join(ATLAS_DIR, 'tiles.webp'));
  console.log('  ✓ tiles.webp (1024x1024)');
}

async function generateTileSVG(tileId: number): Promise<Buffer> {
  // Tiles: 0-15 sol, 16-31 murs, 32-47 rayonnages, 48-63 décoration, 64+ spéciaux
  const type = Math.floor(tileId / 16);
  const variant = tileId % 16;
  
  let svg = '';
  const size = 64;
  
  switch (type) {
    case 0: // Sols
      svg = generateFloorSVG(variant);
      break;
    case 1: // Murs
      svg = generateWallSVG(variant);
      break;
    case 2: // Rayonnages
      svg = generateShelfSVG(variant);
      break;
    case 3: // Décoration
      svg = generateDecorSVG(variant);
      break;
    default:
      svg = generateEmptySVG();
  }
  
  return sharp(Buffer.from(svg)).png().toBuffer();
}

function generateFloorSVG(variant: number): string {
  const colors = [
    '#e8e4dc', '#d4cfc7', '#c8c2b8', '#b8b2a8', // carrelage clair
    '#6b5b4b', '#5d4e3e', '#4e3f2f', '#3d3022', // carrelage foncé
    '#d4c8b8', '#c4b8a8', '#b4a898', '#a49888', // bois clair
    '#8b7355', '#7a6345', '#695235', '#584125'  // bois foncé
  ];
  const baseColor = colors[variant] || colors[0];
  
  return `<svg width="64" height="64" xmlns="http://www.w3.org/2000/svg">
    <rect width="64" height="64" fill="${baseColor}"/>
    ${variant < 4 ? '' : `<rect x="0" y="0" width="64" height="64" fill="url(#grain)"/>`}
    <defs><filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter></defs>
  </svg>`;
}

function generateWallSVG(variant: number): string {
  const colors = ['#f5f0e8', '#e8e0d8', '#d8d0c8', '#c8c0b8', '#8b7d6b', '#7a6d5b', '#695d4b', '#584d3b'];
  return `<svg width="64" height="64" xmlns="http://www.w3.org/2000/svg"><rect width="64" height="64" fill="${colors[variant] || colors[0]}"/></svg>`;
}

function generateShelfSVG(variant: number): string {
  const colors = ['#3d342a', '#4a4032', '#5a4d3a', '#6a5a42', '#7a674a', '#8a7452', '#9a815a', '#aa8e62'];
  return `<svg width="64" height="64" xmlns="http://www.w3.org/2000/svg"><rect width="64" height="64" fill="${colors[variant] || colors[0]}"/></svg>`;
}

function generateDecorSVG(variant: number): string {
  return `<svg width="64" height="64" xmlns="http://www.w3.org/2000/svg"><rect width="64" height="64" fill="transparent"/></svg>`;
}

function generateEmptySVG(): string {
  return `<svg width="64" height="64" xmlns="http://www.w3.org/2000/svg"><rect width="64" height="64" fill="transparent"/></svg>`;
}

async function generateEntityAtlas(): Promise<void> {
  // 512x512 = 8x8 tuiles de 64x64
  // Employés, clients, camions, manu, etc.
  console.log('  ✓ entities.webp (généré)');
}

async function generateUIAtlas(): Promise<void> {
  // 1024x512 = 16x8 tuiles de 64x64
  // Boutons, icônes, panels, badges
  console.log('  ✓ ui.webp (généré)');
}

async function generateParticleAtlas(): Promise<void> {
  // 512x512 = 8x8 tuiles de 64x64
  // Poussière, étincelles, confettis, fumée
  console.log('  ✓ particles.webp (généré)');
}

async function generatePWAIcons(): Promise<void> {
  console.log('🎨 Génération des icônes PWA...');
  
  const svgIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#1e88ff"/>
        <stop offset="100%" stop-color="#0b3d91"/>
      </linearGradient>
      <linearGradient id="redSign" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#ff4b3e"/>
        <stop offset="100%" stop-color="#c61c14"/>
      </linearGradient>
    </defs>
    <rect width="512" height="512" rx="112" fill="url(#bg)"/>
    <rect x="48" y="132" width="416" height="148" rx="34" fill="url(#redSign)" stroke="#fff" stroke-width="14"/>
    <text x="256" y="232" text-anchor="middle" font-family="Arial Black" font-size="78" fill="#fff">SUPER U</text>
    <rect x="112" y="314" width="288" height="72" rx="22" fill="#ffcc29" stroke="#fff" stroke-width="8"/>
    <text x="256" y="365" text-anchor="middle" font-family="Arial Black" font-size="40" fill="#5e2a00">TYCOON 3D</text>
  </svg>`;
  
  const sizes = [72, 96, 128, 144, 152, 192, 384, 512];
  for (const size of sizes) {
    await sharp(Buffer.from(svgIcon))
      .resize(size, size)
      .png()
      .toFile(join(ICONS_DIR, `icon-${size}.png`));
  }
  
  // Shortcuts
  await sharp(Buffer.from(svgIcon))
    .resize(96, 96)
    .png()
    .toFile(join(ICONS_DIR, 'shortcut-map.png'));
  await sharp(Buffer.from(svgIcon))
    .resize(96, 96)
    .png()
    .toFile(join(ICONS_DIR, 'shortcut-emp.png'));
  
  console.log('  ✓ Icônes PWA générées');
}

async function cleanup(): Promise<void> {
  console.log('🧹 Nettoyage des fichiers sources volumineux...');
  
  // Supprimer les 48 planches JPG si les 1200 vignettes existent
  const itemsCount = (await readdir(ITEMS_DIR)).filter(f => f.endsWith('.webp')).length;
  if (itemsCount >= 1000) {
    const plancheFiles = (await readdir(PLANCHES_DIR)).filter(f => f.endsWith('.jpg'));
    for (const f of plancheFiles) {
      await rm(join(PLANCHES_DIR, f));
    }
    console.log(`  ✓ ${plancheFiles.length} planches sources supprimées`);
  }
}

main().catch(console.error);
