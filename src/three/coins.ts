import * as THREE from 'three';
import type { CoinId } from './coinLooks';
import { coinEdgeTexture, coinFaceTextures } from './textures';

// The toss coin: the bust on its top side (+y), the cross on the other. Built at radius 1; scale
// the mesh to put it on the match table.

export const COIN_R = 1;
export const COIN_H = 0.09;

/** A coin in one look. The caller owns it: free it with disposeTree. */
export function buildCoin(_id: CoinId): THREE.Mesh {
  const bust = coinFaceTextures('bust');
  const cross = coinFaceTextures('cross');
  const metal = { metalness: 0.85, roughness: 0.42, bumpScale: 3, envMapIntensity: 2.6 };
  const coin = new THREE.Mesh(new THREE.CylinderGeometry(COIN_R, COIN_R * 0.99, COIN_H, 96, 1), [
    new THREE.MeshStandardMaterial({ map: coinEdgeTexture(), metalness: 0.9, roughness: 0.45 }),
    new THREE.MeshStandardMaterial({ map: bust.map, bumpMap: bust.bump, ...metal }),
    new THREE.MeshStandardMaterial({ map: cross.map, bumpMap: cross.bump, ...metal }),
  ]);
  // hammered coins are never perfectly round
  coin.scale.set(1, 1, 0.97);
  coin.castShadow = true;
  coin.receiveShadow = true;
  return coin;
}
