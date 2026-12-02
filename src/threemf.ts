// 3MF export: a zip with the model XML and one PNG texture per part. Kept free of the DOM so it can be unit tested.
import { strToU8, zipSync } from 'three/examples/jsm/libs/fflate.module.js';

export interface Part3mf {
  name: string;
  // Flat list of x, y, z per vertex, in model units.
  vertices: number[];
  // Flat list of three vertex indices per triangle.
  triangles: number[];
  // Flat list of u, v per vertex, with v measured from the top of the image (3MF convention).
  uvs: number[];
  texturePng: Uint8Array;
}

// Model units are millimetres. The scene is about two units tall, so this makes the model about 100 mm.
export const MODEL_SCALE = 50;

const NS_CORE = 'http://schemas.microsoft.com/3dmanufacturing/core/2015/02';
const NS_MATERIAL = 'http://schemas.microsoft.com/3dmanufacturing/material/2015/02';

const safeName = (name: string): string => name.replace(/[^a-z0-9-]/gi, '-');

export function model3mfXml(parts: Part3mf[], scale: number = MODEL_SCALE): string {
  const resources: string[] = [];
  const items: string[] = [];
  parts.forEach((part, index) => {
    const textureId = index * 3 + 1;
    const groupId = index * 3 + 2;
    const objectId = index * 3 + 3;
    const vertexCount = part.vertices.length / 3;
    const uvCount = part.uvs.length / 2;
    if (uvCount !== vertexCount) throw new Error(`${part.name}: ${uvCount} uvs for ${vertexCount} vertices`);

    resources.push(
      `<m:texture2d id="${textureId}" path="/3D/Textures/${safeName(part.name)}.png" contenttype="image/png" tilestyleu="wrap" tilestylev="wrap" filter="auto"/>`,
    );
    const coords: string[] = [];
    for (let i = 0; i < uvCount; i++) {
      coords.push(`<m:tex2coord u="${part.uvs[i * 2]}" v="${1 - (part.uvs[i * 2 + 1] ?? 0)}"/>`);
    }
    resources.push(`<m:texture2dgroup id="${groupId}" texid="${textureId}">${coords.join('')}</m:texture2dgroup>`);

    const vertices: string[] = [];
    for (let i = 0; i < vertexCount; i++) {
      const x = (part.vertices[i * 3] ?? 0) * scale;
      const y = (part.vertices[i * 3 + 1] ?? 0) * scale;
      const z = (part.vertices[i * 3 + 2] ?? 0) * scale;
      vertices.push(`<vertex x="${x}" y="${y}" z="${z}"/>`);
    }
    const triangles: string[] = [];
    for (let i = 0; i < part.triangles.length; i += 3) {
      const a = part.triangles[i];
      const b = part.triangles[i + 1];
      const c = part.triangles[i + 2];
      triangles.push(`<triangle v1="${a}" v2="${b}" v3="${c}" pid="${groupId}" p1="${a}" p2="${b}" p3="${c}"/>`);
    }
    resources.push(
      `<object id="${objectId}" type="model" name="${safeName(part.name)}"><mesh>` +
        `<vertices>${vertices.join('')}</vertices>` +
        `<triangles>${triangles.join('')}</triangles>` +
        `</mesh></object>`,
    );
    items.push(`<item objectid="${objectId}"/>`);
  });

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<model unit="millimeter" xml:lang="en-US" xmlns="${NS_CORE}" xmlns:m="${NS_MATERIAL}">` +
    `<resources>${resources.join('')}</resources>` +
    `<build>${items.join('')}</build>` +
    `</model>`
  );
}

// The whole .3mf package as bytes, ready to download.
export function build3mf(parts: Part3mf[], scale: number = MODEL_SCALE): Uint8Array {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>` +
        `<Default Extension="png" ContentType="image/png"/>` +
        `</Types>`,
    ),
    '_rels/.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>` +
        `</Relationships>`,
    ),
    '3D/3dmodel.model': strToU8(model3mfXml(parts, scale)),
  };
  for (const part of parts) {
    files[`3D/Textures/${safeName(part.name)}.png`] = part.texturePng;
  }
  return zipSync(files);
}

// File name for a saved model: sweater-model-<yyyymmdd-hhmmss>.3mf, with the time in local time.
export function modelFileName(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  const stamp =
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `sweater-model-${stamp}.3mf`;
}
