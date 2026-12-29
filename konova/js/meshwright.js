// Meshwright 3D engine: sculpts a JSON model spec into textured meshes (signed distance fields, cloth and hair simulation).
// Brought over from the Meshwright studio and adapted to this page's three.js. Pure maths plus canvas textures; no server.
'use strict';
var Meshwright = (() => {
( function () {

	const _tempNormal = new THREE.Vector3();
	function getUv( faceDirVector, normal, uvAxis, projectionAxis, radius, sideLength ) {

		const totArcLength = 2 * Math.PI * radius / 4;

		// length of the planes between the arcs on each axis
		const centerLength = Math.max( sideLength - 2 * radius, 0 );
		const halfArc = Math.PI / 4;

		// Get the vector projected onto the Y plane
		_tempNormal.copy( normal );
		_tempNormal[ projectionAxis ] = 0;
		_tempNormal.normalize();

		// total amount of UV space alloted to a single arc
		const arcUvRatio = 0.5 * totArcLength / ( totArcLength + centerLength );

		// the distance along one arc the point is at
		const arcAngleRatio = 1.0 - _tempNormal.angleTo( faceDirVector ) / halfArc;
		if ( Math.sign( _tempNormal[ uvAxis ] ) === 1 ) {

			return arcAngleRatio * arcUvRatio;

		} else {

			// total amount of UV space alloted to the plane between the arcs
			const lenUv = centerLength / ( totArcLength + centerLength );
			return lenUv + arcUvRatio + arcUvRatio * ( 1.0 - arcAngleRatio );

		}

	}

	class RoundedBoxGeometry extends THREE.BoxGeometry {

		constructor( width = 1, height = 1, depth = 1, segments = 2, radius = 0.1 ) {

			// ensure segments is odd so we have a plane connecting the rounded corners
			segments = segments * 2 + 1;

			// ensure radius isn't bigger than shortest side
			radius = Math.min( width / 2, height / 2, depth / 2, radius );
			super( 1, 1, 1, segments, segments, segments );

			// if we just have one segment we're the same as a regular box
			if ( segments === 1 ) return;
			const geometry2 = this.toNonIndexed();
			this.index = null;
			this.attributes.position = geometry2.attributes.position;
			this.attributes.normal = geometry2.attributes.normal;
			this.attributes.uv = geometry2.attributes.uv;

			//

			const position = new THREE.Vector3();
			const normal = new THREE.Vector3();
			const box = new THREE.Vector3( width, height, depth ).divideScalar( 2 ).subScalar( radius );
			const positions = this.attributes.position.array;
			const normals = this.attributes.normal.array;
			const uvs = this.attributes.uv.array;
			const faceTris = positions.length / 6;
			const faceDirVector = new THREE.Vector3();
			const halfSegmentSize = 0.5 / segments;
			for ( let i = 0, j = 0; i < positions.length; i += 3, j += 2 ) {

				position.fromArray( positions, i );
				normal.copy( position );
				normal.x -= Math.sign( normal.x ) * halfSegmentSize;
				normal.y -= Math.sign( normal.y ) * halfSegmentSize;
				normal.z -= Math.sign( normal.z ) * halfSegmentSize;
				normal.normalize();
				positions[ i + 0 ] = box.x * Math.sign( position.x ) + normal.x * radius;
				positions[ i + 1 ] = box.y * Math.sign( position.y ) + normal.y * radius;
				positions[ i + 2 ] = box.z * Math.sign( position.z ) + normal.z * radius;
				normals[ i + 0 ] = normal.x;
				normals[ i + 1 ] = normal.y;
				normals[ i + 2 ] = normal.z;
				const side = Math.floor( i / faceTris );
				switch ( side ) {

					case 0:
						// right

						// generate UVs along Z then Y
						faceDirVector.set( 1, 0, 0 );
						uvs[ j + 0 ] = getUv( faceDirVector, normal, 'z', 'y', radius, depth );
						uvs[ j + 1 ] = 1.0 - getUv( faceDirVector, normal, 'y', 'z', radius, height );
						break;
					case 1:
						// left

						// generate UVs along Z then Y
						faceDirVector.set( - 1, 0, 0 );
						uvs[ j + 0 ] = 1.0 - getUv( faceDirVector, normal, 'z', 'y', radius, depth );
						uvs[ j + 1 ] = 1.0 - getUv( faceDirVector, normal, 'y', 'z', radius, height );
						break;
					case 2:
						// top

						// generate UVs along X then Z
						faceDirVector.set( 0, 1, 0 );
						uvs[ j + 0 ] = 1.0 - getUv( faceDirVector, normal, 'x', 'z', radius, width );
						uvs[ j + 1 ] = getUv( faceDirVector, normal, 'z', 'x', radius, depth );
						break;
					case 3:
						// bottom

						// generate UVs along X then Z
						faceDirVector.set( 0, - 1, 0 );
						uvs[ j + 0 ] = 1.0 - getUv( faceDirVector, normal, 'x', 'z', radius, width );
						uvs[ j + 1 ] = 1.0 - getUv( faceDirVector, normal, 'z', 'x', radius, depth );
						break;
					case 4:
						// front

						// generate UVs along X then Y
						faceDirVector.set( 0, 0, 1 );
						uvs[ j + 0 ] = 1.0 - getUv( faceDirVector, normal, 'x', 'y', radius, width );
						uvs[ j + 1 ] = 1.0 - getUv( faceDirVector, normal, 'y', 'x', radius, height );
						break;
					case 5:
						// back

						// generate UVs along X then Y
						faceDirVector.set( 0, 0, - 1 );
						uvs[ j + 0 ] = getUv( faceDirVector, normal, 'x', 'y', radius, width );
						uvs[ j + 1 ] = 1.0 - getUv( faceDirVector, normal, 'y', 'x', radius, height );
						break;

				}

			}

		}

	}

	THREE.RoundedBoxGeometry = RoundedBoxGeometry;

} )();
( function () {

	/**
 * https://github.com/google/model-viewer/blob/master/packages/model-viewer/src/three-components/EnvironmentScene.ts
 */
	class RoomEnvironment extends THREE.Scene {

		constructor() {

			super();
			const geometry = new THREE.BoxGeometry();
			geometry.deleteAttribute( 'uv' );
			const roomMaterial = new THREE.MeshStandardMaterial( {
				side: THREE.BackSide
			} );
			const boxMaterial = new THREE.MeshStandardMaterial();
			const mainLight = new THREE.PointLight( 0xffffff, 5.0, 28, 2 );
			mainLight.position.set( 0.418, 16.199, 0.300 );
			this.add( mainLight );
			const room = new THREE.Mesh( geometry, roomMaterial );
			room.position.set( - 0.757, 13.219, 0.717 );
			room.scale.set( 31.713, 28.305, 28.591 );
			this.add( room );
			const box1 = new THREE.Mesh( geometry, boxMaterial );
			box1.position.set( - 10.906, 2.009, 1.846 );
			box1.rotation.set( 0, - 0.195, 0 );
			box1.scale.set( 2.328, 7.905, 4.651 );
			this.add( box1 );
			const box2 = new THREE.Mesh( geometry, boxMaterial );
			box2.position.set( - 5.607, - 0.754, - 0.758 );
			box2.rotation.set( 0, 0.994, 0 );
			box2.scale.set( 1.970, 1.534, 3.955 );
			this.add( box2 );
			const box3 = new THREE.Mesh( geometry, boxMaterial );
			box3.position.set( 6.167, 0.857, 7.803 );
			box3.rotation.set( 0, 0.561, 0 );
			box3.scale.set( 3.927, 6.285, 3.687 );
			this.add( box3 );
			const box4 = new THREE.Mesh( geometry, boxMaterial );
			box4.position.set( - 2.017, 0.018, 6.124 );
			box4.rotation.set( 0, 0.333, 0 );
			box4.scale.set( 2.002, 4.566, 2.064 );
			this.add( box4 );
			const box5 = new THREE.Mesh( geometry, boxMaterial );
			box5.position.set( 2.291, - 0.756, - 2.621 );
			box5.rotation.set( 0, - 0.286, 0 );
			box5.scale.set( 1.546, 1.552, 1.496 );
			this.add( box5 );
			const box6 = new THREE.Mesh( geometry, boxMaterial );
			box6.position.set( - 2.193, - 0.369, - 5.547 );
			box6.rotation.set( 0, 0.516, 0 );
			box6.scale.set( 3.875, 3.487, 2.986 );
			this.add( box6 );

			// -x right
			const light1 = new THREE.Mesh( geometry, createAreaLightMaterial( 50 ) );
			light1.position.set( - 16.116, 14.37, 8.208 );
			light1.scale.set( 0.1, 2.428, 2.739 );
			this.add( light1 );

			// -x left
			const light2 = new THREE.Mesh( geometry, createAreaLightMaterial( 50 ) );
			light2.position.set( - 16.109, 18.021, - 8.207 );
			light2.scale.set( 0.1, 2.425, 2.751 );
			this.add( light2 );

			// +x
			const light3 = new THREE.Mesh( geometry, createAreaLightMaterial( 17 ) );
			light3.position.set( 14.904, 12.198, - 1.832 );
			light3.scale.set( 0.15, 4.265, 6.331 );
			this.add( light3 );

			// +z
			const light4 = new THREE.Mesh( geometry, createAreaLightMaterial( 43 ) );
			light4.position.set( - 0.462, 8.89, 14.520 );
			light4.scale.set( 4.38, 5.441, 0.088 );
			this.add( light4 );

			// -z
			const light5 = new THREE.Mesh( geometry, createAreaLightMaterial( 20 ) );
			light5.position.set( 3.235, 11.486, - 12.541 );
			light5.scale.set( 2.5, 2.0, 0.1 );
			this.add( light5 );

			// +y
			const light6 = new THREE.Mesh( geometry, createAreaLightMaterial( 100 ) );
			light6.position.set( 0.0, 20.0, 0.0 );
			light6.scale.set( 1.0, 0.1, 1.0 );
			this.add( light6 );

		}
		dispose() {

			const resources = new Set();
			this.traverse( object => {

				if ( object.isMesh ) {

					resources.add( object.geometry );
					resources.add( object.material );

				}

			} );
			for ( const resource of resources ) {

				resource.dispose();

			}

		}

	}
	function createAreaLightMaterial( intensity ) {

		const material = new THREE.MeshBasicMaterial();
		material.color.setScalar( intensity );
		return material;

	}

	THREE.RoomEnvironment = RoomEnvironment;

} )();
function mergeVertices( geometry, tolerance = 1e-4 ) {
tolerance = Math.max( tolerance, Number.EPSILON );
const hashToIndex = {};
const indices = geometry.getIndex();
const positions = geometry.getAttribute( 'position' );
const vertexCount = indices ? indices.count : positions.count;
let nextIndex = 0;
const attributeNames = Object.keys( geometry.attributes );
const tmpAttributes = {};
const tmpMorphAttributes = {};
const newIndices = [];
const getters = [ 'getX', 'getY', 'getZ', 'getW' ];
const setters = [ 'setX', 'setY', 'setZ', 'setW' ];
for ( let i = 0, l = attributeNames.length; i < l; i ++ ) {
const name = attributeNames[ i ];
const attr = geometry.attributes[ name ];
tmpAttributes[ name ] = new THREE.BufferAttribute( new attr.array.constructor( attr.count * attr.itemSize ), attr.itemSize, attr.normalized );
const morphAttr = geometry.morphAttributes[ name ];
if ( morphAttr ) {
tmpMorphAttributes[ name ] = new THREE.BufferAttribute( new morphAttr.array.constructor( morphAttr.count * morphAttr.itemSize ), morphAttr.itemSize, morphAttr.normalized );
}
}
const decimalShift = Math.log10( 1 / tolerance );
const shiftMultiplier = Math.pow( 10, decimalShift );
for ( let i = 0; i < vertexCount; i ++ ) {
const index = indices ? indices.getX( i ) : i;
let hash = '';
for ( let j = 0, l = attributeNames.length; j < l; j ++ ) {
const name = attributeNames[ j ];
const attribute = geometry.getAttribute( name );
const itemSize = attribute.itemSize;
for ( let k = 0; k < itemSize; k ++ ) {
hash += `${~ ~ ( attribute[ getters[ k ] ]( index ) * shiftMultiplier )},`;
}
}
if ( hash in hashToIndex ) {
newIndices.push( hashToIndex[ hash ] );
} else {
for ( let j = 0, l = attributeNames.length; j < l; j ++ ) {
const name = attributeNames[ j ];
const attribute = geometry.getAttribute( name );
const morphAttr = geometry.morphAttributes[ name ];
const itemSize = attribute.itemSize;
const newarray = tmpAttributes[ name ];
const newMorphArrays = tmpMorphAttributes[ name ];
for ( let k = 0; k < itemSize; k ++ ) {
const getterFunc = getters[ k ];
const setterFunc = setters[ k ];
newarray[ setterFunc ]( nextIndex, attribute[ getterFunc ]( index ) );
if ( morphAttr ) {
for ( let m = 0, ml = morphAttr.length; m < ml; m ++ ) {
newMorphArrays[ m ][ setterFunc ]( nextIndex, morphAttr[ m ][ getterFunc ]( index ) );
}
}
}
}
hashToIndex[ hash ] = nextIndex;
newIndices.push( nextIndex );
nextIndex ++;
}
}
const result = geometry.clone();
for ( const name in geometry.attributes ) {
const tmpAttribute = tmpAttributes[ name ];
result.setAttribute( name, new THREE.BufferAttribute( tmpAttribute.array.slice( 0, nextIndex * tmpAttribute.itemSize ), tmpAttribute.itemSize, tmpAttribute.normalized ) );
if ( ! ( name in tmpMorphAttributes ) ) continue;
for ( let j = 0; j < tmpMorphAttributes[ name ].length; j ++ ) {
const tmpMorphAttribute = tmpMorphAttributes[ name ][ j ];
result.morphAttributes[ name ][ j ] = new THREE.BufferAttribute( tmpMorphAttribute.array.slice( 0, nextIndex * tmpMorphAttribute.itemSize ), tmpMorphAttribute.itemSize, tmpMorphAttribute.normalized );
}
}
result.setIndex( newIndices );
return result;
}
const E = (() => { const RoundedBoxGeometry = THREE.RoundedBoxGeometry;
// Geometry engine: signed-distance sculpting -> surface-nets mesh, parametric solids, PBR textures.



const D = Math.PI / 180, num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
const v3 = (a, d = [0, 0, 0]) => Array.isArray(a) ? [num(a[0], d[0]), num(a[1], d[1]), num(a[2], d[2])] : typeof a === 'number' ? [a, a, a] : d.slice();
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;

/* ---------- noise ---------- */
function h3(x, y, z) { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 ^ 0x5bd1e995); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function noise(x, y, z) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); let u = x - X, v = y - Y, w = z - Z;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(h3(X, Y, Z), h3(X + 1, Y, Z), u), l(h3(X, Y + 1, Z), h3(X + 1, Y + 1, Z), u), v),
    l(l(h3(X, Y, Z + 1), h3(X + 1, Y, Z + 1), u), l(h3(X, Y + 1, Z + 1), h3(X + 1, Y + 1, Z + 1), u), v), w) * 2 - 1;
}
const fbm3 = (x, y, z, o) => { let s = 0, a = .5; for (let i = 0; i < o; i++) { s += a * noise(x, y, z); x = x * 2.03 + 7; y = y * 2.03 + 3; z = z * 2.03 + 5; a *= .5; } return s; };
function detailFn(d) {
  if (!d || !d.amp) return null;
  if (d.type === 'bark') return { amp: clamp(num(d.amp, .008), 0, .06), bark: true, w: clamp(num(d.width, .045), .004, 2), l: clamp(num(d.length, .28), .01, 8), f: () => 0 };
  const amp = clamp(num(d.amp, 0), 0, .2), s = clamp(num(d.scale, 10), .2, 200), t = d.type;
  if (t === 'ridged') return { amp, f: (x, y, z) => amp * (1 - 2 * Math.abs(fbm3(x * s, y * s, z * s, 4)) * 2) };
  if (t === 'cracks') return { amp, f: (x, y, z) => -amp * Math.pow(1 - Math.min(1, Math.abs(fbm3(x * s, y * s, z * s, 3)) * 5), 3) };
  if (t === 'folds') return { amp, f: (x, y, z) => amp * Math.sin(Math.atan2(x, z) * s + fbm3(x * 4, y * 3, z * 4, 2) * 5) };
  return { amp, f: (x, y, z) => amp * 2 * fbm3(x * s, y * s, z * s, 4) };
}

/* ---------- SDF shapes ---------- */
const KINDS = { sphere: 0, ellipsoid: 1, capsule: 2, box: 3, cylinder: 4, torus: 5, shard: 6, rock: 7 };
function compile(s) {
  const kind = KINDS[s.kind]; if (kind === undefined) return null;
  const o = { kind, op: s.op === 'sub' ? 1 : s.op === 'int' ? 2 : 0, k: clamp(num(s.k, 0), 0, 1), m: !!s.mirror, p: v3(s.p), R: null };
  if (kind === 0) { o.r = Math.max(.001, num(s.r, .1)); o.ext = o.r; }
  if (kind === 1) { o.s = v3(s.r, [.1, .1, .1]).map(x => Math.max(.001, Math.abs(x))); o.ext = Math.max(...o.s); }
  if (kind === 2) {
    const a = v3(s.a, o.p), b = v3(s.b, [a[0], a[1] + .1, a[2]]); o.a = a; o.d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; o.l2 = Math.max(1e-9, o.d[0] ** 2 + o.d[1] ** 2 + o.d[2] ** 2);
    o.r = Math.max(.0008, num(s.r, .05)); o.r2 = Math.max(.0008, num(s.r2, o.r)); o.p = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]; o.ext = Math.sqrt(o.l2) / 2 + Math.max(o.r, o.r2);
  }
  if (kind === 7) { /* chiselled boulder: 15 jittered planes, exact distance to each */
    const h = v3(s.size, [.1, .1, .08]).map(x => Math.max(.004, Math.abs(x))), Z = unit(v3(s.normal, [0, 0, 1])); let up = v3(s.up, [0, 1, 0]), d = dot(up, Z); up = up.map((v, i) => v - Z[i] * d); if (Math.hypot(...up) < .05) { up = Math.abs(Z[1]) < .8 ? [0, 1, 0] : [0, 0, 1]; d = dot(up, Z); up = up.map((v, i) => v - Z[i] * d); }
    const Y = unit(up), X = cross(Y, Z); o.hs = h; o.mn = Math.min(...h); o.pl = []; const sd = num(s.seed, Math.round((o.p[0] * 31 + o.p[1] * 57 + o.p[2] * 91) * 100)) | 0; o.sd = sd;
    for (let j = 0; j < 15; j++) { const cy = 1 - 2 * (j + .5) / 15, a = j * 2.399963 + sd * .37, r = Math.sqrt(1 - cy * cy), n = unit([Math.cos(a) * r + (h3(sd, j, 1) - .5) * .55, cy + (h3(sd, j, 2) - .5) * .55, Math.sin(a) * r + (h3(sd, j, 3) - .5) * .55]), w = [0, 1, 2].map(i => n[0] / h[0] * X[i] + n[1] / h[1] * Y[i] + n[2] / h[2] * Z[i]), g = Math.hypot(...w); o.pl.push(w[0] / g, w[1] / g, w[2] / g, (.80 + .17 * h3(sd, j, 4)) / g); } o.ext = Math.max(...h) * 1.12;
  }
  if (kind === 6) {
    const a = v3(s.a, o.p), b = v3(s.b, [a[0], a[1] + .1, a[2]]), Y = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...Y) || 1e-4; o.a = a; o.l = l; o.Y = Y.map(v => v / l); let n = v3(s.normal, [0, 0, 1]); const dt = n[0] * o.Y[0] + n[1] * o.Y[1] + n[2] * o.Y[2]; n = n.map((v, i) => v - o.Y[i] * dt); let m = Math.hypot(...n); if (m < 1e-3) { n = Math.abs(o.Y[0]) < .8 ? [1, 0, 0] : [0, 0, 1]; const q = n[0] * o.Y[0] + n[2] * o.Y[2]; n = n.map((v, i) => v - o.Y[i] * q); m = Math.hypot(...n); } o.Z = n.map(v => v / m);
    o.r = Math.max(.002, num(s.r, .03)); o.fl = clamp(num(s.flat, .42), .12, 1); o.bend = clamp(num(s.bend, .1), -.6, .6) * l; o.p = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]; o.ext = l / 2 + o.r + Math.abs(o.bend);
  }
  if (kind === 3) { o.s = v3(s.size, [.1, .1, .1]).map(x => Math.max(.001, Math.abs(x) / 2)); o.rd = Math.min(num(s.round, .01), ...o.s); o.ext = Math.hypot(...o.s); }
  if (kind === 4) { o.r = Math.max(.001, num(s.r, .1)); o.h = Math.max(.001, num(s.h, .1) / 2); o.rd = Math.min(num(s.round, .005), o.r, o.h); o.ext = Math.hypot(o.r, o.h); }
  if (kind === 5) { o.r = Math.max(.001, num(s.R, .1)); o.r2 = Math.max(.0008, num(s.r, .02)); o.ext = o.r + o.r2; }
  if (s.rot && kind !== 0 && kind !== 2) { const e = v3(s.rot); const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(e[0] * D, e[1] * D, e[2] * D)).transpose().elements; o.R = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]]; }
  /* wood-grain frame: origin and long axis of the shape */
  let Y = [0, 1, 0]; if (kind === 2) { const l = Math.sqrt(o.l2); Y = o.d.map(v => v / l); o.go = o.a; } else if (kind === 6) { Y = o.Y; o.go = o.a; } else { o.go = o.p; if (o.s) { const i = o.s.indexOf(Math.max(...o.s)); Y = o.R ? o.R.slice(i * 3, i * 3 + 3) : [0, 1, 2].map(j => +(j === i)); } }
  const w = Math.abs(Y[0]) < .8 ? [1, 0, 0] : [0, 0, 1], q = w[0] * Y[0] + w[2] * Y[2], X = w.map((v, i) => v - Y[i] * q), xl = Math.hypot(...X); o.gX = X.map(v => v / xl); o.gY = Y; o.gZ = [o.gX[1] * Y[2] - o.gX[2] * Y[1], o.gX[2] * Y[0] - o.gX[0] * Y[2], o.gX[0] * Y[1] - o.gX[1] * Y[0]]; if (s._X) { const e = s._X, d = dot(e, Y), t = unit(e.map((v, i) => v - Y[i] * d)); o.gX = t; o.gZ = cross(t, Y); } o.gy = num(s._y, 0); o.seed = s._s !== undefined ? s._s : h3(Math.round(o.go[0] * 97), Math.round(o.go[1] * 97), Math.round(o.go[2] * 97)) * 40;
  return o;
}
const RK = [0, 0];
function dist(o, x, y, z) {
  if (o.m && x * o.p[0] < 0) x = -x;
  if (o.kind === 2) {
    const a = o.a, d = o.d, px = x - a[0], py = y - a[1], pz = z - a[2]; const t = clamp((px * d[0] + py * d[1] + pz * d[2]) / o.l2, 0, 1);
    return Math.hypot(px - d[0] * t, py - d[1] * t, pz - d[2] * t) - (o.r + (o.r2 - o.r) * t);
  }
  if (o.kind === 7) {
    const px = x - o.p[0], py = y - o.p[1], pz = z - o.p[2], P = o.pl, far = Math.sqrt(px * px + py * py + pz * pz); if (far > o.ext * 2.4) return far - o.ext; let a = -1e9, b = -1e9, k = 0;
    for (let j = 0; j < 60; j += 4) { const d = P[j] * px + P[j + 1] * py + P[j + 2] * pz - P[j + 3]; if (d > a) { b = a; a = d; k = j >> 2; } else if (d > b) b = d; } RK[0] = a - b; RK[1] = k; const q = o.mn * .17, h = Math.max(q - (a - b), 0) / q; return a + h * h * q * .25;
  }
  if (o.kind === 6) {
    const px = x - o.a[0], py = y - o.a[1], pz = z - o.a[2], h = px * o.Y[0] + py * o.Y[1] + pz * o.Y[2], t = clamp(h / o.l, 0, 1), zz = px * o.Z[0] + py * o.Z[1] + pz * o.Z[2] - o.bend * 4 * t * (1 - t), rx = px - h * o.Y[0], ry = py - h * o.Y[1], rz = pz - h * o.Y[2], tot = rx * rx + ry * ry + rz * rz, z0 = px * o.Z[0] + py * o.Z[1] + pz * o.Z[2], xx = Math.sqrt(Math.max(0, tot - z0 * z0)), R = o.r * Math.pow(1 - t, .8) * (.8 + .65 * t) + .0012, e = h - t * o.l;
    return (Math.sqrt(xx * xx + zz * zz / (o.fl * o.fl) + e * e) - R) * (o.fl + (1 - o.fl) * .25);
  }
  x -= o.p[0]; y -= o.p[1]; z -= o.p[2];
  if (o.R) { const R = o.R, a = R[0] * x + R[1] * y + R[2] * z, b = R[3] * x + R[4] * y + R[5] * z; z = R[6] * x + R[7] * y + R[8] * z; x = a; y = b; }
  switch (o.kind) {
    case 0: return Math.sqrt(x * x + y * y + z * z) - o.r;
    case 1: { const s = o.s, k0 = Math.hypot(x / s[0], y / s[1], z / s[2]), k1 = Math.hypot(x / (s[0] * s[0]), y / (s[1] * s[1]), z / (s[2] * s[2])); return k1 < 1e-9 ? -Math.min(...s) : k0 * (k0 - 1) / k1; }
    case 3: { const s = o.s, r = o.rd, a = Math.abs(x) - s[0] + r, b = Math.abs(y) - s[1] + r, c = Math.abs(z) - s[2] + r; return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - r; }
    case 4: { const a = Math.hypot(x, z) - o.r + o.rd, b = Math.abs(y) - o.h + o.rd; return Math.min(Math.max(a, b), 0) + Math.hypot(Math.max(a, 0), Math.max(b, 0)) - o.rd; }
    case 5: { const q = Math.hypot(x, z) - o.r; return Math.hypot(q, y) - o.r2; }
  }
}
function evalList(L, x, y, z) {
  let d = 1e3;
  for (let i = 0; i < L.length; i++) {
    const o = L[i], k = o.k; if (o.op !== 2 && d < 900) { const mx = o.m && x * o.p[0] < 0 ? -x : x, a = mx - o.p[0], b = y - o.p[1], c = z - o.p[2], R = o.op === 0 ? d + k + o.ext : o.ext + k - Math.min(d, 0); if (R < 0 || a * a + b * b + c * c > R * R) continue; }
    const e = dist(o, x, y, z);
    if (o.op === 0) { if (k > 0 && d < 900) { const h = Math.max(k - Math.abs(d - e), 0) / k; d = Math.min(d, e) - h * h * k * .25; } else if (e < d) d = e; }
    else if (o.op === 1) { if (k > 0) { const h = Math.max(k - Math.abs(-e - d), 0) / k; d = Math.max(d, -e) + h * h * k * .25; } else if (-e > d) d = -e; }
    else { if (k > 0) { const h = Math.max(k - Math.abs(e - d), 0) / k; d = Math.max(d, e) + h * h * k * .25; } else if (e > d) d = e; }
  }
  return d;
}
/* stretched cells that follow each limb: long wooden plates with dark gaps between them */
function cell3(x, y, z) { const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); let a = 9, b = 9, id = 0; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) { const cx = X + i, cy = Y + j, cz = Z + k, h = h3(cx, cy, cz), dx = cx + h - x, dy = cy + (h * 61.7) % 1 - y, dz = cz + (h * 397.3) % 1 - z, d = dx * dx + dy * dy + dz * dz; if (d < a) { b = a; a = d; id = (h * 17.3) % 1; } else if (d < b) b = d; } return [Math.sqrt(b) - Math.sqrt(a), id]; }
const BK = [0, 0, 0];
/* baked surface shading: plate gaps, rock facets with pale edges, dark seams where boulders meet */
function shade(L, D, det, x, y, z) {
  let m = 1e9, m2 = 1e9, bi = -1; for (let i = 0; i < L.length; i++) { if (L[i].op) continue; const d = dist(L[i], x, y, z); if (d < m) { m2 = m; m = d; bi = i; } else if (d < m2) m2 = d; } const o = L[bi];
  if (o && o.kind === 7) { dist(o, L[bi].m && x * o.p[0] < 0 ? x : x, y, z); const e = RK[0] / o.mn, f = h3(o.sd, RK[1], 7), n = noise(x / o.mn * 2.4, y / o.mn * 2.4, z / o.mn * 2.4), gap = (m2 - m) / o.mn; return (.56 + .28 * f + .12 * n) * (1 + .50 * (1 - ss(.02, .15, e))) * (.10 + .90 * ss(.01, .16, gap)); }
  if (det?.bark) { bark(L, D, x, y, z); return (.16 + .84 * ss(.05, .7, BK[0])) * (.74 + .34 * BK[1]) * (.62 + .62 * ss(.3, .72, BK[2])); } return .9;
}
function bark(L, D, x, y, z) {
  let m = 1e9; for (let i = 0; i < L.length; i++) { D[i] = L[i].op === 0 ? dist(L[i], x, y, z) : 1e9; if (D[i] < m) m = D[i]; } const s = D.w * .16; let W = 0, p = 0, id = 0, f = 0;
  for (let i = 0; i < L.length; i++) { const w = Math.exp((m - D[i]) / s); if (w < .06) continue; const o = L[i], mx = o.m && x * o.p[0] < 0 ? -x : x, a = mx - o.go[0], b = y - o.go[1], c = z - o.go[2], u = a * o.gX[0] + b * o.gX[1] + c * o.gX[2], v = a * o.gY[0] + b * o.gY[1] + c * o.gY[2] + o.gy, q = a * o.gZ[0] + b * o.gZ[1] + c * o.gZ[2], n = noise(u / D.w * .5 + o.seed, v / D.l * 1.4, q / D.w * .5) * .55, e = cell3(u / D.w + n + o.seed, v / D.l + o.seed * 3.7, q / D.w - n); W += w; p += w * ss(0, .3, e[0]); id += w * e[1]; f += w * (noise(u / D.w * 6 + n * 5, v / D.l * 2.6, q / D.w * 6) * .5 + .5); }
  BK[0] = p / W; BK[1] = id / W; BK[2] = f / W;
}
/* curved limb: a smooth line with a list of radii becomes a run of tapered capsules with continuous grain */
function expand(shapes) {
  return (shapes || []).flatMap((s, si) => { if (!s || s.kind !== 'curve' || !Array.isArray(s.points) || s.points.length < 2) return [s]; const c = curve(s.points), rad = Array.isArray(s.rad) && s.rad.length ? s.rad.map(v => num(v, .03)) : [num(s.r, .05), num(s.r2, num(s.r, .05))], n = Math.min(44, Math.max(6, (s.points.length - 1) * 6)), P = c.getSpacedPoints(n).map(v => v.toArray()), out = []; let X = null, y = 0; const sd = h3(si, Math.round(P[0][0] * 90), Math.round(P[0][1] * 90)) * 40, at = t => { const f = t * (rad.length - 1), i = Math.min(rad.length - 2, Math.floor(f)); return rad.length < 2 ? rad[0] : rad[i] + (rad[i + 1] - rad[i]) * (f - i); };
    for (let i = 0; i < n; i++) { const d = P[i + 1].map((v, j) => v - P[i][j]), l = Math.hypot(...d) || 1e-5, Y = d.map(v => v / l); if (!X) X = Math.abs(Y[0]) < .8 ? [1, 0, 0] : [0, 0, 1]; const q = dot(X, Y); X = unit(X.map((v, j) => v - Y[j] * q)); out.push({ kind: 'capsule', a: P[i], b: P[i + 1], r: at(i / n), r2: at((i + 1) / n), k: i ? .001 : num(s.k, .02), mirror: s.mirror, op: s.op, _X: X, _y: y, _s: sd }); y += l; } return out; });
}
function makeField(shapes) {
  const L = expand(shapes).map(compile).filter(Boolean), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const o of L) if (o.op === 0) { const e = o.ext + o.k * .3; for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], o.p[i] - e); hi[i] = Math.max(hi[i], o.p[i] + e); } if (o.m) { lo[0] = Math.min(lo[0], -o.p[0] - e); hi[0] = Math.max(hi[0], -o.p[0] + e); } }
  return { L, lo, hi, ok: lo[0] < hi[0] };
}
/* distance to everything solid; far groups are skipped by their bounds */
function worldDist(fields, x, y, z, far = 1) {
  let d = far;
  for (const f of fields) {
    const dx = Math.max(f.lo[0] - x, 0, x - f.hi[0]), dy = Math.max(f.lo[1] - y, 0, y - f.hi[1]), dz = Math.max(f.lo[2] - z, 0, z - f.hi[2]);
    if (dx * dx + dy * dy + dz * dz >= d * d && d > 0) continue;
    const e = evalList(f.L, x, y, z); if (e < d) d = e;
  }
  return d;
}

/* ---------- surface nets on a sparse block grid ---------- */
const B = 8, N1 = B + 1;
async function sculpt(field, voxel, det, tick) {
  const pad = voxel * 2 + (det ? det.amp * 1.5 : 0), o = field.lo.map(v => v - pad), n = field.hi.map((v, i) => Math.max(1, Math.ceil((v + pad - o[i]) / voxel / B)));
  const total = n[0] * n[1] * n[2]; if (total > 3e6) throw new Error('Part too large for this quality');
  const blocks = new Array(total), hd = voxel * B * .867, amp = det ? det.amp * 1.5 : 0, pos = [], nor = [], tin = [], lit = det?.bark || field.L.some(o => o.kind === 7), vals = new Float32Array(8);
  for (let bz = 0, bi = 0; bz < n[2]; bz++) {
    await tick();
    for (let by = 0; by < n[1]; by++) for (let bx = 0; bx < n[0]; bx++, bi++) {
      const cx = o[0] + (bx + .5) * B * voxel, cy = o[1] + (by + .5) * B * voxel, cz = o[2] + (bz + .5) * B * voxel;
      const c = evalList(field.L, cx, cy, cz); if (Math.abs(c) > hd * 1.7 + amp) continue;
      const near = field.L.filter(s => { const e = dist(s, cx, cy, cz); return s.op === 0 ? e < c + hd * 3.4 + s.k * 2 : s.op === 1 ? e < hd * 3 + s.k : true; });
      const Dn = new Float64Array(near.length); if (det?.bark) { Dn.w = det.w; Dn.l = det.l; }
      const f = det?.bark ? (x, y, z) => { const d = evalList(near, x, y, z); if (Math.abs(d) > amp + voxel * 2) return d; bark(near, Dn, x, y, z); return d + det.amp * (1.2 - BK[0] - BK[2] * .2); } : det ? (x, y, z) => { const d = evalList(near, x, y, z); return Math.abs(d) < amp + voxel * 2 ? d - det.f(x, y, z) : d; } : (x, y, z) => evalList(near, x, y, z);
      const g = new Float32Array(N1 * N1 * N1); let q = 0, neg = 0;
      for (let k = 0; k < N1; k++) for (let j = 0; j < N1; j++) for (let i = 0; i < N1; i++) { const v = f(o[0] + (bx * B + i) * voxel, o[1] + (by * B + j) * voxel, o[2] + (bz * B + k) * voxel); g[q++] = v; if (v < 0) neg++; }
      if (!neg || neg === q) continue;
      const id = new Int32Array(B * B * B).fill(-1);
      for (let k = 0; k < B; k++) for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) {
        let mask = 0; for (let c8 = 0; c8 < 8; c8++) { const v = g[(i + (c8 & 1)) + N1 * ((j + (c8 >> 1 & 1)) + N1 * (k + (c8 >> 2)))]; vals[c8] = v; if (v < 0) mask |= 1 << c8; }
        if (mask === 0 || mask === 255) continue;
        let sx = 0, sy = 0, sz = 0, m = 0;
        for (let a = 0; a < 8; a++) for (let ax = 0; ax < 3; ax++) { const b = a | 1 << ax; if (b === a) continue; const u = vals[a], w = vals[b]; if (u < 0 === w < 0) continue; const t = u / (u - w); sx += (a & 1) + (ax === 0 ? t : 0); sy += (a >> 1 & 1) + (ax === 1 ? t : 0); sz += (a >> 2) + (ax === 2 ? t : 0); m++; }
        let x = o[0] + (bx * B + i + sx / m) * voxel, y = o[1] + (by * B + j + sy / m) * voxel, z = o[2] + (bz * B + k + sz / m) * voxel;
        const e = voxel * .5; let gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e); const l = Math.hypot(gx, gy, gz) || 1;
        id[i + B * (j + B * k)] = pos.length / 3; pos.push(x, y, z); nor.push(gx / l, gy / l, gz / l); if (lit) tin.push(shade(near, Dn, det, x, y, z));
      }
      blocks[bi] = { g, id };
    }
  }
  const vert = (x, y, z) => { if (x < 0 || y < 0 || z < 0) return -1; const b = blocks[(x >> 3) + n[0] * ((y >> 3) + n[1] * (z >> 3))]; return b ? b.id[(x & 7) + B * ((y & 7) + B * (z & 7))] : -1; };
  const idx = [], step = [1, N1, N1 * N1];
  for (let bz = 0, bi = 0; bz < n[2]; bz++) for (let by = 0; by < n[1]; by++) for (let bx = 0; bx < n[0]; bx++, bi++) {
    const b = blocks[bi]; if (!b) continue;
    for (let k = 0; k < B; k++) for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) {
      const p = i + N1 * (j + N1 * k), s = b.g[p] < 0, x = bx * B + i, y = by * B + j, z = bz * B + k;
      for (let ax = 0; ax < 3; ax++) {
        if (b.g[p + step[ax]] < 0 === s) continue;
        const u = ax === 0 ? [0, 1, 0] : ax === 1 ? [0, 0, 1] : [1, 0, 0], w = ax === 0 ? [0, 0, 1] : ax === 1 ? [1, 0, 0] : [0, 1, 0];
        const a = vert(x, y, z), c = vert(x - u[0], y - u[1], z - u[2]), d = vert(x - u[0] - w[0], y - u[1] - w[1], z - u[2] - w[2]), e = vert(x - w[0], y - w[1], z - w[2]);
        if (a < 0 || c < 0 || d < 0 || e < 0) continue;
        if (s) idx.push(a, c, d, a, d, e); else idx.push(a, d, c, a, e, d);
      }
    }
  }
  return { pos: Float32Array.from(pos), nor: Float32Array.from(nor), idx: Uint32Array.from(idx), tint: tin.length ? tin : null };
}
function unit(a) { const l = Math.hypot(...a) || 1; return a.map(v => v / l); } function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; } function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
const gradF = (f, p, e = .008) => unit([evalList(f.L, p[0] + e, p[1], p[2]) - evalList(f.L, p[0] - e, p[1], p[2]), evalList(f.L, p[0], p[1] + e, p[2]) - evalList(f.L, p[0], p[1] - e, p[2]), evalList(f.L, p[0], p[1], p[2] + e) - evalList(f.L, p[0], p[1], p[2] - e)]);
const project = (f, p, n = 12) => { p = p.slice(); for (let i = 0; i < n; i++) { const d = evalList(f.L, ...p); if (Math.abs(d) < 1e-4) break; const g = gradF(f, p); p = p.map((v, j) => v - g[j] * d * .9); } return p; };
/* drape a line over a sculpted part: runes, straps, vines, scars */
function snapPoints(pts, f, lift, closed) { const o = [], P = pts.map(a => v3(a)), n = closed ? P.length : P.length - 1; for (let i = 0; i < n; i++) for (let k = 0; k < 6; k++) { const a = P[i], b = P[(i + 1) % P.length]; o.push(a.map((v, j) => v + (b[j] - v) * k / 6)); } if (!closed) o.push(P[P.length - 1]); return o.map(p => { const q = project(f, p), g = gradF(f, q, .02); return q.map((v, j) => v + g[j] * lift); }); }
/* leaves, feathers, scales or spikes covering a sculpted part like fur */
function buildScatter(p, f, q) {
  const R = p.region || {}, lo = v3(R.min, f.lo), hi = v3(R.max, f.hi), sz = Array.isArray(p.size) ? [num(p.size[0], .1), num(p.size[1], .15)] : [num(p.size, .12) * .85, num(p.size, .12) * 1.15], sp = Math.max(.004, num(p.spacing, sz[0] * .3)), up = clamp(num(p.up, -1), -1, 1), flow = v3(p.flow, [0, 0, -1]), item = p.item || 'leaf', wd = clamp(num(p.width, item === 'scale' ? .8 : item === 'feather' ? .22 : .36), .05, 2), lift = clamp(num(p.lift, .2), -.3, 1.5), jit = clamp(num(p.jitter, .15), 0, 1), cap = clamp(num(p.max, 420) | 0, 1, 900), S = [], cellM = new Map(), key = a => a.map(v => Math.floor(v / sp)).join();
  let k = 0; const rn = () => h3(k++, 71, 913 + (f.L.length | 0)); for (let t = 0; t < 26000 && S.length < cap; t++) { let a = [0, 1, 2].map(i => lo[i] + (hi[i] - lo[i]) * rn()); if (Math.abs(evalList(f.L, ...a)) > Math.max(sz[1] * 1.5, .25 * (hi[1] - lo[1]))) continue; a = project(f, a, 8); if (Math.abs(evalList(f.L, ...a)) > .01 || a.some((v, i) => v < lo[i] - 1e-3 || v > hi[i] + 1e-3)) continue; const g = gradF(f, a, .02); if (g[1] < up) continue; const c = a.map(v => Math.floor(v / sp)); let ok = true; for (let i = -1; i < 2 && ok; i++) for (let j = -1; j < 2 && ok; j++) for (let l = -1; l < 2 && ok; l++) for (const b of cellM.get([c[0] + i, c[1] + j, c[2] + l].join()) || []) if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < sp) { ok = false; break; } if (!ok) continue; const m = key(a); cellM.has(m) ? cellM.get(m).push(a) : cellM.set(m, [a]); S.push([a, g]); }
  const pos = [], uv = [], tint = [], idx = [], nt = q < 150 ? 5 : 8, ns = q < 150 ? 3 : 5;
  for (const [a, g] of S) {
    let d = flow.map((v, i) => v + (rn() - .5) * 2 * jit + (i === 0 ? g[0] * num(p.spread, .3) : 0)); d = d.map((v, i) => v - g[i] * dot(d, g)); d = unit(d); const ang = lift * (.6 + .8 * rn()), L = sz[0] + (sz[1] - sz[0]) * rn(), W = L * wd * (.85 + .3 * rn()), dr = num(p.droop, .25) * (.5 + rn()), d0 = d.map((v, i) => v * Math.cos(ang) + g[i] * Math.sin(ang)), n0 = g.map((v, i) => v * Math.cos(ang) - d[i] * Math.sin(ang)), s0 = cross(n0, d0), sh = .78 + .3 * rn(), b = pos.length / 3; let c = a.map((v, i) => v - g[i] * L * .05);
    if (item === 'spike') { const m = 7; for (let i = 0; i <= nt; i++) { const t = i / nt, A = -dr * t, dd = d0.map((v, j) => v * Math.cos(A) + n0[j] * Math.sin(A)), nn = n0.map((v, j) => v * Math.cos(A) - d0[j] * Math.sin(A)); if (i) c = c.map((v, j) => v + dd[j] * L / nt); const rr = W * .5 * Math.pow(1 - t, .85) + .0004; for (let j = 0; j <= m; j++) { const th = j / m * 6.2832; for (let e = 0; e < 3; e++) pos.push(c[e] + (s0[e] * Math.cos(th) + nn[e] * Math.sin(th)) * rr); uv.push(j / m, t); tint.push(sh * (.55 + .5 * t)); if (i < nt && j < m) { const v = b + i * (m + 1) + j; idx.push(v, v + 1, v + m + 1, v + 1, v + m + 2, v + m + 1); } } } continue; }
    for (let i = 0; i <= nt; i++) { const t = i / nt, A = -dr * Math.pow(t, 1.3), dd = d0.map((v, j) => v * Math.cos(A) + n0[j] * Math.sin(A)), nn = n0.map((v, j) => v * Math.cos(A) - d0[j] * Math.sin(A)); if (i) c = c.map((v, j) => v + dd[j] * L / nt); const w = W * .5 * (i === 0 ? .1 : i === nt ? (item === 'scale' ? .25 : .01) : item === 'scale' ? Math.pow(Math.sin(Math.PI * Math.min(1, .12 + .8 * t)), .5) : Math.pow(Math.sin(Math.PI * Math.pow(t, .68)), item === 'feather' ? .7 : 1.1)); for (let j = 0; j < ns; j++) { const s = j / (ns - 1) * 2 - 1, up2 = Math.pow(Math.abs(s), 1.2) * w * .28; for (let e = 0; e < 3; e++) pos.push(c[e] + s0[e] * s * w + nn[e] * up2); uv.push(.5 + .485 * s, .015 + .97 * t); tint.push(sh * (.42 + .62 * ss(0, .35, t))); if (i < nt && j < ns - 1) { const v = b + i * ns + j; idx.push(v, v + ns, v + 1, v + 1, v + ns, v + ns + 1); } } }
  }
  if (!idx.length) return null; const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(pos), 3)); G.setIndex(idx); G.computeVertexNormals(); return { pos: G.attributes.position.array, nor: G.attributes.normal.array, idx: Uint32Array.from(idx), uv, tint, double: item !== 'spike' };
}

/* ---------- solids ---------- */
const curve = (pts, closed) => new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...v3(p))), !!closed, 'centripetal');
function solidGeo(p, q) {
  const seg = q < 150 ? 20 : q < 320 ? 40 : 72;
  switch (p.kind) {
    case 'box': { const s = v3(p.size, [.1, .1, .1]).map(x => Math.max(.001, Math.abs(x))); return new RoundedBoxGeometry(...s, q < 150 ? 1 : 3, Math.min(num(p.round, Math.min(...s) * .06), Math.min(...s) * .49)); }
    case 'cylinder': { const r = num(p.r, .1), r2 = num(p.r2, r), h = num(p.h, .2), b = Math.min(num(p.round, .004), h * .2, Math.max(r, r2) * .3), n = num(p.sides, 0) >= 3 ? Math.min(64, p.sides | 0) : seg; const pts = [[0, -h / 2], [Math.max(0, r - b), -h / 2], [r, -h / 2 + b], [r2, h / 2 - b], [Math.max(0, r2 - b), h / 2], [0, h / 2]]; const g = hardLathe(pts, n); if (p.sides) return flat(g); return g; }
    case 'lathe': { const c = (Array.isArray(p.points) ? p.points : [[.1, 0], [.1, .2]]).map(a => [Math.max(0, num(a[0], 0)), num(a[1], 0)]); if (p.sharp) return hardLathe(c, seg); const s = new THREE.SplineCurve(c.map(a => new THREE.Vector2(...a))).getPoints(c.length * (q < 150 ? 4 : 8)).map(v => new THREE.Vector2(Math.max(0, v.x), v.y)); return new THREE.LatheGeometry(s, seg); }
    case 'tube': {
      const P = Array.isArray(p.points) && p.points.length > 1 ? p.points : [[0, 0, 0], [0, .2, 0]], c = curve(P, p.closed), r = Math.max(.0008, num(p.r, .02)), r2 = Math.max(.0004, num(p.r2, r)), n = Math.min(400, Math.max(8, P.length * (q < 150 ? 5 : 12))), rs = q < 150 ? 8 : 16;
      const g = new THREE.TubeGeometry(c, n, 1, rs, !!p.closed), a = g.attributes.position, nn = g.attributes.normal; let i = 0; const flatK = num(p.flat, 1);
      for (let s = 0; s <= n; s++) { const t = s / n, R = p.closed ? r : r + (r2 - r) * t, w = c.getPointAt(p.closed ? t % 1 : t); for (let j = 0; j <= rs; j++, i++) a.setXYZ(i, w.x + nn.getX(i) * R, w.y + nn.getY(i) * R * flatK, w.z + nn.getZ(i) * R); }
      if (p.closed) return g; const caps = [0, 1].map(t => { const s = new THREE.SphereGeometry(t ? r2 : r, rs, 8), w = c.getPointAt(t); s.scale(1, flatK, 1); s.translate(w.x, w.y, w.z); return s; }); return join([g, ...caps]);
    }
    case 'extrude': { const s = new THREE.Shape((Array.isArray(p.points) ? p.points : [[0, 0], [.1, 0], [0, .1]]).map(a => new THREE.Vector2(num(a[0], 0), num(a[1], 0)))), d = Math.max(.001, num(p.depth, .05)), b = Math.min(num(p.bevel, .004), d * .45); const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(.0005, d - 2 * b), bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: q < 150 ? 1 : 3, curveSegments: 12 }); g.translate(0, 0, -d / 2 + b); return g; }
    case 'sphere': { const g = new THREE.SphereGeometry(1, seg, seg / 2); g.scale(...v3(p.r, [.1, .1, .1])); return g; }
    case 'torus': { const g = new THREE.TorusGeometry(num(p.R, .1), num(p.r, .02), q < 150 ? 8 : 18, seg); g.rotateX(Math.PI / 2); return g; }
    case 'gem': { const g = new THREE.IcosahedronGeometry(1, 0); g.scale(...v3(p.r, [.05, .08, .05])); return flat(g); }
  }
  return null;
}
function hardLathe(p, n) { const v = []; for (let i = 0; i < p.length - 1; i++) { if (Math.hypot(p[i][0] - p[i + 1][0], p[i][1] - p[i + 1][1]) < 1e-6) continue; const g = new THREE.LatheGeometry([new THREE.Vector2(...p[i]), new THREE.Vector2(...p[i + 1])], n); v.push(g); } return join(v); }
function flat(g) { const f = g.index ? g.toNonIndexed() : g; f.computeVertexNormals(); return f; }
function join(list) {
  let nv = 0, ni = 0; for (const g of list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), I = new Uint32Array(ni); let a = 0, b = 0;
  for (const g of list) { const c = g.attributes.position.count; P.set(g.attributes.position.array.subarray(0, c * 3), a * 3); N.set(g.attributes.normal.array.subarray(0, c * 3), a * 3); if (g.index) for (let i = 0; i < g.index.count; i++) I[b++] = g.index.array[i] + a; else for (let i = 0; i < c; i++) I[b++] = a + i; a += c; }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.BufferAttribute(N, 3)); o.setIndex(new THREE.BufferAttribute(I, 1)); return o;
}
function buildSolid(p, q) {
  let base = solidGeo(p, q); if (!base) return null; base = mergeVertices(join([base]), 1e-6);
  const sc = p.scale === undefined ? [1, 1, 1] : v3(p.scale, [1, 1, 1]), rot = v3(p.rot), out = [], jit = num(p.jitter, 0);
  const m0 = new THREE.Matrix4().compose(new THREE.Vector3(...v3(p.p)), new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0] * D, rot[1] * D, rot[2] * D)), new THREE.Vector3(...sc));
  const reps = [new THREE.Matrix4()], r = p.repeat;
  if (r) {
    const n = clamp(num(r.n, 1) | 0, 1, 200), n2 = clamp(num(r.n2, 1) | 0, 1, 60); if (n * n2 > 1) reps.length = 0; const st = v3(r.step), s2 = v3(r.step2), ax = r.axis === 'x' ? [1, 0, 0] : r.axis === 'z' ? [0, 0, 1] : [0, 1, 0], ctr = v3(r.center);
    if (n * n2 > 1) for (let j = 0; j < n2; j++) for (let i = 0; i < n; i++) {
      const off = r.stagger && j % 2 ? .5 : 0;
      if (r.radial) { const t = new THREE.Matrix4().makeTranslation(...ctr), a = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(...ax), (i + off) / n * num(r.arc, 360) * D); reps.push(t.multiply(a).multiply(new THREE.Matrix4().makeTranslation(-ctr[0] + s2[0] * j, -ctr[1] + s2[1] * j, -ctr[2] + s2[2] * j))); }
      else reps.push(new THREE.Matrix4().makeTranslation(st[0] * (i + off) + s2[0] * j, st[1] * (i + off) + s2[1] * j, st[2] * (i + off) + s2[2] * j));
    }
  }
  reps.forEach((m, i) => {
    if (r && r.skip && h3(i, 7, 3) < r.skip) return;
    const M = m.clone().multiply(m0); if (jit) { const J = k => (h3(i, k, 11) - .5) * 2 * jit; M.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(J(1), J(2), J(3)))).multiply(new THREE.Matrix4().makeTranslation(J(4) * .1, J(5) * .1, J(6) * .1)); }
    const g = base.clone().applyMatrix4(M); if (M.determinant() < 0) flip(g); out.push(g);
    if (p.mirror) { const h = g.clone().applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1)); flip(h); out.push(h); }
  });
  return out.length ? join(out) : null;
}
function flip(g) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i]; a[i] = a[i + 1]; a[i + 1] = t; } }
/* solids as collision shapes for cloth and hair */
function solidField(p) {
  if (p.repeat) return null; const s = { ...p, p: v3(p.p) }, sc = p.scale === undefined ? 1 : Math.max(...v3(p.scale, [1, 1, 1]));
  if (p.kind === 'tube') { const P = p.points || [], L = []; for (let i = 0; i + 1 < P.length; i++) L.push({ kind: 'capsule', a: v3(P[i]).map((v, j) => v * sc + s.p[j]), b: v3(P[i + 1]).map((v, j) => v * sc + s.p[j]), r: p.r, r2: p.r, mirror: p.mirror }); return p.rot ? null : makeField(L); }
  if (p.kind === 'sphere') return makeField([{ ...s, kind: 'ellipsoid' }]);
  if (['box', 'cylinder', 'torus'].includes(p.kind) && sc === 1) return makeField([s]);
  return null;
}

/* ---------- box-projected UVs + baked occlusion ---------- */
async function finish(raw, tile, fields, scale, tick) {
  const { pos, nor, idx } = raw, nv = pos.length / 3, ao = new Float32Array(nv);
  for (let i = 0; i < nv; i++) {
    if (!(i & 4095)) await tick(); let o = 0; const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], a = nor[i * 3], b = nor[i * 3 + 1], c = nor[i * 3 + 2];
    for (let s = 0; s < 4; s++) { const h = scale * [.008, .022, .055, .12][s], d = worldDist(fields, x + a * h, y + b * h, z + c * h, h); o += (h - Math.max(d, -h * .3)) / h * [.3, .3, .25, .2][s]; }
    ao[i] = Math.pow(clamp(1 - o * .85, .12, 1), 1.15); if (raw.tint) ao[i] = raw.uv ? Math.min(1, Math.pow(ao[i], .5) * raw.tint[i]) : Math.min(1, ao[i] * raw.tint[i] * 1.12);
  }
  if (raw.uv) { const g = new THREE.BufferGeometry(), C = new Float32Array(nv * 3); for (let i = 0; i < nv; i++) C[i * 3] = C[i * 3 + 1] = C[i * 3 + 2] = ao[i]; g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(Float32Array.from(raw.uv), 2)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setIndex(new THREE.BufferAttribute(nv < 65536 ? Uint16Array.from(idx) : idx, 1)); return g; }
  const map = [new Int32Array(nv).fill(-1), new Int32Array(nv).fill(-1), new Int32Array(nv).fill(-1)], src = [], ax = [], out = new Uint32Array(idx.length);
  for (let t = 0; t < idx.length; t += 3) {
    let a = 0, b = 0, c = 0; for (let j = 0; j < 3; j++) { const v = idx[t + j] * 3; a += nor[v]; b += nor[v + 1]; c += nor[v + 2]; } a = Math.abs(a); b = Math.abs(b); c = Math.abs(c);
    const k = a > b && a > c ? 0 : b > c ? 1 : 2; for (let j = 0; j < 3; j++) { const v = idx[t + j]; let w = map[k][v]; if (w < 0) { w = map[k][v] = src.length; src.push(v); ax.push(k); } out[t + j] = w; }
  }
  const n = src.length, P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2), C = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const v = src[i] * 3, k = ax[i]; for (let j = 0; j < 3; j++) { P[i * 3 + j] = pos[v + j]; N[i * 3 + j] = nor[v + j]; C[i * 3 + j] = ao[src[i]]; } U[i * 2] = (k === 0 ? pos[v + 2] : pos[v]) / tile; U[i * 2 + 1] = (k === 1 ? pos[v + 2] : pos[v + 1]) / tile; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setIndex(new THREE.BufferAttribute(n < 65536 ? Uint16Array.from(out) : out, 1)); return g;
}

/* ---------- tileable PBR textures ---------- */
const hex = c => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ''); const n = m ? parseInt(m[1], 16) : 0x999999; return [n >> 16, n >> 8 & 255, n & 255]; };
const lat = (x, y, p, s) => h3(((x % p) + p) % p, ((y % p) + p) % p, s);
function vn(u, v, p, s) { const x = u * p, y = v * p, X = Math.floor(x), Y = Math.floor(y); let a = x - X, b = y - Y; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); const q = lat(X, Y, p, s), r = lat(X + 1, Y, p, s), t = lat(X, Y + 1, p, s), w = lat(X + 1, Y + 1, p, s); return q + (r - q) * a + (t - q) * b + (q - r - t + w) * a * b; }
const fb = (u, v, p, s, o = 5) => { let r = 0, a = .5, n = 0; for (let i = 0; i < o; i++) { r += a * vn(u, v, p, s + i); n += a; a *= .55; p *= 2; } return r / n; };
function cell(u, v, p, s) { const x = u * p, y = v * p, X = Math.floor(x), Y = Math.floor(y); let a = 9, b = 9, id = 0; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const cx = X + i, cy = Y + j, d = Math.hypot(cx + lat(cx, cy, p, s) - x, cy + lat(cx, cy, p, s + 9) - y); if (d < a) { b = a; a = d; id = lat(cx, cy, p, s + 5); } else if (d < b) b = d; } return [a, b, id]; }
const brick = (u, v, nx, ny, gap, s) => { const r = Math.floor(v * ny), x = u * nx + (r % 2) * .5, c = Math.floor(x), fx = x - c, fy = v * ny - r; const e = Math.min(fx, 1 - fx) * ny / nx * 2, f = Math.min(fy, 1 - fy); return [clamp(Math.min(e, f) / gap, 0, 1), lat(((c % nx) + nx) % nx, r, 997, s), fy]; };
const ss = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
// each surface returns [height 0-1, blend to second colour 0-1, roughness, metal, bump strength, shade]
const S = {
  plain: (u, v) => { const n = fb(u, v, 8, 1); return [n * .3, n * .4, .6, 0, .5, 1]; },
  skin: (u, v) => { const c = cell(u, v, 90, 3), n = fb(u, v, 5, 2); return [c[0] * .6 + n * .3, ss(.45, .8, n) * .5, .5 + n * .1, 0, .06, .97 + n * .05]; },
  leather: (u, v) => { const c = cell(u, v, 34, 4), n = fb(u, v, 6, 8), w = ss(0, .16, c[1] - c[0]); return [w * .7 + n * .3, ss(.5, .85, n) * .8, .5 + n * .25, 0, .8, .7 + w * .3]; },
  fabric: (u, v) => { const n = 80, a = Math.sin(u * n * 6.2832), b = Math.sin(v * n * 6.2832), over = (Math.floor(u * n * 2) + Math.floor(v * n * 2)) % 2, f = fb(u, v, 5, 6); return [(over ? Math.abs(a) : Math.abs(b)) * .8 + f * .2, ss(.4, .8, f) * .6, .88, 0, .6, .86 + f * .2]; },
  steel: (u, v) => { const n = fb(u, v, 6, 3), s = vn(u * 1, v * 24 % 1, 64, 7), d = Math.pow(vn(u, v, 200, 5), 14); return [n * .5 - d * .8 + s * .05, ss(.55, .85, n) * .7, .27 + n * .25 + d * .3, 1, .3, 1 - d * .4]; },
  gold: (u, v) => { const n = fb(u, v, 8, 5); return [n * .5, ss(.5, .85, n) * .6, .22 + n * .2, 1, .3, 1]; },
  rust: (u, v) => { const n = fb(u, v, 5, 11, 6), r = ss(.42, .62, n); return [n * .4 + r * vn(u, v, 120, 2) * .6, r, .4 + r * .5, 1 - r * .85, 1, 1]; },
  wood: (u, v) => { const w = fb(u, v, 3, 2, 3), g = fb(u, v * .999, 2, 7, 3), ring = Math.abs(Math.sin((u * 14 + w * 3.2) * 3.1416)), f = lat(Math.floor(u * 256), 0, 256, 3) * .5 + vn(u, v, 128, 9) * .3; return [ring * .5 + f * .5, clamp((1 - ring) * .7 + g * .3, 0, 1), .72, 0, .8, .8 + f * .25]; },
  planks: (u, v) => { const n = 6, r = Math.floor(v * n), f = v * n - r, e = ss(0, .05, Math.min(f, 1 - f)), t = lat(r, 1, n, 4), g = vn(u, v, 6, r) * .5 + Math.abs(Math.sin((v * 60 + fb(u, v, 4, 3, 3) * 6) * 3.14)) * .5; return [e * (.6 + g * .4), g * .6 + t * .4, .8, 0, 1.4, (.65 + t * .4) * (.35 + e * .65)]; },
  stone: (u, v) => { const n = fb(u, v, 5, 1, 6), c = Math.pow(1 - Math.abs(fb(u, v, 6, 31) * 2 - 1), 9); return [n * .9 - c * .35, ss(.4, .75, n), .86, 0, 1.4, .82 + n * .3 - c * .3]; },
  brick: (u, v) => { const [b, id] = brick(u, v, 5, 10, .12, 2), n = fb(u, v, 12, 4); return [ss(0, 1, b) * .75 + n * .25, b < .5 ? 1 : id * .35 + n * .2, .88, 0, 1.6, b < .5 ? .8 : .72 + id * .4]; },
  shingles: (u, v) => { const [b, id, fy] = brick(u, v, 7, 8, .06, 6), n = fb(u, v, 14, 5); return [b * (1 - fy * .6) + n * .15, id * .7 + n * .2, .85, 0, 1.8, (.55 + id * .5) * (.4 + b * .6)]; },
  plaster: (u, v) => { const n = fb(u, v, 6, 21, 6), c = Math.pow(1 - Math.abs(fb(u, v, 4, 41) * 2 - 1), 22); return [n * .5 - c * .6, ss(.52, .7, n), .93, 0, 1, 1 - c * .35]; },
  bone: (u, v) => { const n = fb(u, v, 7, 13, 6), p = Math.pow(vn(u, v, 80, 4), 6); return [n * .6 - p * .5, ss(.35, .8, n) * .8, .6, 0, .7, 1 - p * .4]; },
  scales: (u, v) => { const n = 16, r = Math.floor(v * n), x = u * n + (r % 2) * .5, c = Math.floor(x), fx = x - c - .5, fy = v * n - r, d = Math.hypot(fx * 1.15, (fy - .95) * .75), h = ss(.72, .1, d), id = lat(((c % n) + n) % n, r, 97, 3); return [h, id * .6 + (1 - h) * .4, .42 + (1 - h) * .3, .05, 1.5, .55 + h * .5]; },
  crystal: (u, v) => { const c = cell(u, v, 7, 6); return [c[2] * .5, c[2], .08, 0, .25, .85 + c[2] * .3]; },
  moss: (u, v) => { const n = fb(u, v, 6, 17, 6), m = vn(u, v, 110, 3) * .5 + vn(u, v, 60, 8) * .5; return [n * .5 + m * .5, ss(.3, .75, n * .6 + m * .4), .96, 0, 1.6, .6 + m * .6]; },
  rock: (u, v) => { const n = fb(u, v, 4, 51, 4), g = fb(u, v, 18, 7, 3); return [n * .35 + g * .25, ss(.40, .78, n) * .5 + ss(.55, .8, g) * .2, .88, 0, .45, .92 + g * .16]; },
  bark: (u, v) => { const w = fb(u, v, 4, 5, 3), a = vn(u + w * .06, v, 48, 3), b = vn(u, v, 6, 9), f = a * .6 + vn(u + w * .06, v * 1, 128, 6) * .4; const g = fb(u, v, 7, 15, 4); return [f * .5 + g * .3, clamp(ss(.62, .28, f) * .22 + ss(.35, .75, g) * .28 + b * .08, 0, 1), .8, 0, .35, .93 + f * .14]; },
  leaf: (u, v) => { const s = Math.abs((u - .5) / .485), t = 1 - v, q = t * 9.5 - s * 2.1 * (1 - .35 * t), ph = q - Math.floor(q), vd = Math.min(ph, 1 - ph) / 9.5, vein = Math.exp(-((vd / .006) ** 2)) * ss(1, .7, s) * ss(.03, .12, t), mw = .06 * (1 - .75 * t), mid = ss(mw * 1.3, mw * .6, s), ed = ss(.78, .98, s), n = fb(u, v, 6, 4, 4); return [.5 + mid * .4 - vein * .35 - ed * .2, clamp(1 - ss(0, .8, t + (n - .5) * .4), 0, 1), .9, 0, .6, (1 - vein * .4) * (1 - ed * .7) * (1 + mid * .35) * (.88 + n * .24)]; },
  feather: (u, v) => { const s = Math.abs((u - .5) / .485), t = 1 - v, b = Math.abs(Math.sin((t * 46 - s * 9) * 3.1416)), mid = ss(.09, .04, s); return [.4 + b * .3 + mid * .4, clamp(1 - t * 1.1, 0, 1), .7, 0, .8, (.72 + b * .28) * (1 - ss(.85, 1, s) * .45) * (1 + mid * .3)]; },
  ground: (u, v) => { const n = fb(u, v, 5, 19, 6), c = cell(u, v, 26, 8), s = c[2] > .7 ? ss(.4, .15, c[0]) : 0; return [n * .7 + s * .5, clamp(ss(.35, .75, n) + s * .5, 0, 1), .95, 0, 1.6, .75 + n * .35]; },
};
S.metal = S.steel; S.plastic = (u, v) => [vn(u, v, 200, 1) * .3, 0, .35, 0, .1, 1]; S.hair = (u, v) => [0, 0, .78, 0, 0, 1]; S.emissive = S.plain;
const SURFACES = Object.keys(S).filter(k => k !== 'metal' && k !== 'hair');
const TILE = { skin: .35, leather: .4, fabric: .25, steel: .5, metal: .5, gold: .4, rust: .6, wood: .6, planks: 1.2, stone: .9, brick: 1.2, shingles: 1.4, plaster: 1.6, bone: .5, scales: .35, crystal: .5, moss: .8, ground: 1, plastic: .3, plain: .6, rock: .7, bark: .4, leaf: 1, feather: 1, emissive: .5, hair: .3 };
const cache = new Map();
function textures(m, size) {
  const kind = S[m.surface] ? m.surface : 'plain', key = [kind, m.color, m.color2, m.rough, size].join(); if (cache.has(key)) return cache.get(key);
  const f = S[kind], A = hex(m.color), B2 = m.color2 ? hex(m.color2) : A.map(c => c * .72), H = new Float32Array(size * size), mk = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };
  const cc = mk(), cn = mk(), cr = mk(), x1 = cc.getContext('2d'), x2 = cn.getContext('2d'), x3 = cr.getContext('2d'), a = x1.createImageData(size, size), b = x2.createImageData(size, size), c = x3.createImageData(size, size); let str = 1; const rk = typeof m.rough === 'number' ? m.rough - f(.3, .3)[2] : 0;
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) { const r = f(x / size, y / size), q = i * 4; H[i] = r[0]; str = r[4]; for (let k = 0; k < 3; k++) a.data[q + k] = (A[k] + (B2[k] - A[k]) * r[1]) * r[5]; a.data[q + 3] = c.data[q + 3] = b.data[q + 3] = 255; c.data[q] = 255; c.data[q + 1] = clamp(r[2] + rk, .04, 1) * 255; c.data[q + 2] = r[3] * 255; }
  const st = str * size / 200; for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const q = (y * size + x) * 4, dx = (H[y * size + (x + 1) % size] - H[y * size + (x + size - 1) % size]) * st, dy = (H[((y + 1) % size) * size + x] - H[((y + size - 1) % size) * size + x]) * st, l = 1 / Math.hypot(dx, dy, 1); b.data[q] = (-dx * l * .5 + .5) * 255; b.data[q + 1] = (dy * l * .5 + .5) * 255; b.data[q + 2] = (l * .5 + .5) * 255; }
  x1.putImageData(a, 0, 0); x2.putImageData(b, 0, 0); x3.putImageData(c, 0, 0);
  const T = (cv, srgb) => { const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.encoding = THREE.sRGBEncoding; return t; };
  const o = { map: T(cc, true), normalMap: T(cn), orm: T(cr) }; if (cache.size > 40) cache.clear(); cache.set(key, o); return o;
}
/* leaves keep their upward shading when seen from behind */
function softLeaf(M) { M.envMapIntensity = .5; M.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0')); }; M.customProgramCacheKey = () => 'leaf'; return M; }
function material(m, size) {
  const t = textures(m, size), M = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, roughnessMap: t.orm, metalnessMap: t.orm, roughness: 1, metalness: 1, vertexColors: true }); M.name = m.name;
  const e = m.surface === 'emissive' ? num(m.glow, 2) : num(m.glow, 0); if (e > 0) { M.emissive.set(/^#[0-9a-f]{6}$/i.test(m.color) ? m.color : '#ffffff'); M.emissiveIntensity = Math.min(e, 6) * (m.surface === 'emissive' ? .42 : .5); if (m.surface === 'emissive') M.color.setScalar(.3); }
  if (m.surface === 'leaf' || m.surface === 'feather') softLeaf(M);
  return M;
}

const joinFields = F => { const L = F.flatMap(f => f.L), lo = [0, 1, 2].map(i => Math.min(...F.map(f => f.lo[i]))), hi = [0, 1, 2].map(i => Math.max(...F.map(f => f.hi[i]))); return { L, lo, hi, ok: true }; };
/* stone skin: boulders set into the surface of another part, returned as sculpt shapes */
function bouldersOn(p, f) {
  const R = p.region || {}, lo = v3(R.min, f.lo), hi = v3(R.max, f.hi), sz = Array.isArray(p.size) ? [num(p.size[0], .08), num(p.size[1], .14)] : [num(p.size, .1) * .85, num(p.size, .1) * 1.15], sp = num(p.spacing, (sz[0] + sz[1]) * .72), th = clamp(num(p.thick, .55), .2, 1.2), up = num(p.up, -1), dn = num(p.down, 1), out = [], cap = Math.min(160, num(p.max, 90)), half = p.mirror !== false; let k = 0; const rn = () => h3(k++, 17, 331), mid = f.lo.map((v, i) => (v + f.hi[i]) / 2);
  for (let t = 0; t < 9000 && out.length < cap; t++) { let a = [0, 1, 2].map(i => lo[i] + (hi[i] - lo[i]) * rn()); if (half) a[0] = Math.abs(a[0]); a = project(f, a, 10); if (Math.abs(evalList(f.L, ...a)) > .012 || a.some((v, i) => v < lo[i] - .001 && !(half && i === 0) || v > hi[i] + .001)) continue; const g = gradF(f, a, .03); if (g[1] < up || g[1] > dn) continue; if (out.some(o => Math.hypot(a[0] - o.c[0], a[1] - o.c[1], a[2] - o.c[2]) < sp)) continue; const c = half && a[0] < sz[0] * .5, r = sz[0] + (sz[1] - sz[0]) * rn(); if (c) { a[0] = 0; g[0] = 0; } out.push({ kind: 'rock', c: a, p: a.map((v, i) => v - g[i] * r * th * .35), size: [r * (.9 + .25 * rn()), r * (.9 + .25 * rn()), r * th], normal: g, up: [0, 1, .3 * (rn() - .5)], mirror: half && !c, seed: k, k: .003 }); }
  return out;
}
/* a small tree: rooted trunk and boughs as sculpt shapes, plus overlapping leaf clouds */
function treeParts(p, q) {
  const b = v3(p.p), top = v3(p.top, [b[0], b[1] + .3, b[2]]), r = num(p.r, .05), d = top.map((v, i) => v - b[i]), H = Math.hypot(...d), cr = Array.isArray(p.crowns) && p.crowns.length ? p.crowns.filter(Array.isArray).slice(0, 12).map(c => [num(c[0], top[0]), num(c[1], top[1]), num(c[2], top[2]), clamp(num(c[3], H * .4), .01, 20)]) : [[top[0], top[1] + H * .42, top[2], H * .5], ...[0, 1, 2, 3].map(i => [top[0] + Math.cos(i * 1.57 + .5) * H * .52, top[1] + H * .1, top[2] + Math.sin(i * 1.57 + .5) * H * .52, H * .36])], sh = [], at = t => b.map((v, i) => v + d[i] * t);
  sh.push({ kind: 'curve', points: [at(-.18), at(.08), at(.5), top], rad: [r * 1.7, r * 1.15, r * .85, r * .68], k: .03 }); for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283 + .4, o = [Math.cos(a), 0, Math.sin(a)]; sh.push({ kind: 'curve', points: [at(.14), at(0).map((v, j) => v + o[j] * r * 1.8 + (j === 1 ? r * .3 : 0)), at(0).map((v, j) => v + o[j] * r * 3 - (j === 1 ? r * 1.1 : 0))], rad: [r * .6, r * .45, r * .06], k: r * .5 }); }
  for (const c of cr) sh.push({ kind: 'curve', points: [at(.62), top.map((v, i) => v * .5 + c[i] * .5 - (i === 1 ? c[3] * .1 : 0)), [c[0], c[1] - c[3] * .2, c[2]]], rad: [r * .55, r * .36, r * .15], k: r * .4 });
  let n0 = 5; const rn = () => h3(n0++, 41, Math.round(b[0] * 97 + b[2] * 31)), pos = [], nor = [], uv = [], tint = [], idx = [], full = q < 150 ? 46 : q < 320 ? 120 : 190, tot = cr.reduce((a, c) => a + c[3], 0) / cr.length;
  for (const c of cr) { const lobes = [[c[0], c[1], c[2], c[3], 1], ...[0, 1, 2, 3, 4].map(i => { const a = i * 1.257 + rn() * 1.2; return [c[0] + Math.cos(a) * c[3] * .72, c[1] + (rn() * .28 - .18) * c[3], c[2] + Math.sin(a) * c[3] * .72, c[3] * (.5 + rn() * .14), .5]; })];
    for (const l of lobes) { const N = Math.round(full * l[4] * clamp(c[3] / tot, .5, 1.6)), R = l[3], C = [l[0], l[1], l[2]];
      for (let i = 0; i < N; i++) { const y = 1 - 1.75 * (i + .5) / N, a = i * 2.39996 + rn() * .3, k = Math.sqrt(Math.max(0, 1 - y * y)), u = [Math.cos(a) * k, y, Math.sin(a) * k], e = R * (.80 + .14 * rn()), P = [C[0] + u[0] * e, C[1] + u[1] * e * .62, C[2] + u[2] * e]; if (lobes.some(m => m !== l && Math.hypot(P[0] - m[0], (P[1] - m[1]) / .62, P[2] - m[2]) < m[3] * .72)) continue; const lit = clamp(.55 + u[1] * .34 + (P[1] - c[1]) / c[3] * .3 + (rn() - .5) * .22, .24, 1), o = unit([u[0] + (rn() - .5) * .8, u[1] * .35 - .25 + (rn() - .5) * .6, u[2] + (rn() - .5) * .8]), n = unit([u[0], u[1] + .35, u[2]]), dd = dot(o, n), n1 = unit(n.map((v, j) => v - o[j] * dd)), s = cross(n1, o), L = R * .44 * (.8 + .4 * rn()) * (q < 150 ? 1.5 : 1), W = L * .82, v0 = pos.length / 3, T = [0, .35, .72, 1], ww = [.12, .92, .78, .02], sn = unit([u[0] * .9 + n1[0] * .3, u[1] * .9 + .4, u[2] * .9 + n1[2] * .3]);
        for (let t = 0; t < 4; t++) for (let j = -1; j < 2; j++) { const dr = -.22 * T[t] * T[t] * L, up = Math.abs(j) * W * ww[t] * .10; pos.push(...[0, 1, 2].map(m => P[m] + o[m] * L * (T[t] - .15) + s[m] * j * W * .5 * ww[t] + n1[m] * (up + dr))); nor.push(...sn); uv.push(.5 + .485 * j, .015 + .97 * T[t]); tint.push(lit * (.62 + .38 * T[t])); if (t < 3 && j < 1) { const v = v0 + t * 3 + j + 1; idx.push(v, v + 3, v + 1, v + 1, v + 3, v + 4); } } } } }
  return { shapes: sh, leaves: { pos: Float32Array.from(pos), nor: Float32Array.from(nor), idx: Uint32Array.from(idx), uv, tint, double: true } };
}

return { v3, detailFn, makeField, worldDist, sculpt, snapPoints, buildScatter, join, buildSolid, solidField, finish, SURFACES, TILE, textures, softLeaf, material, joinFields, bouldersOn, treeParts }; })();
const Sim = (() => { const { worldDist, v3 } = E;
// Cloth (position-based dynamics) and strand hair, colliding with the sculpted distance field.


const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d), cl = (x, a, b) => Math.max(a, Math.min(b, x));
let seed = 1; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const world = { wind: 1.2, gravity: 9.8, stiff: 1, gust: 0, angle: .5, t: 0, kidCap: 99 };

function wind(p, i, out) { const t = world.t, w = world.wind + world.gust, n = Math.sin(t * 1.7 + p[i] * 3 + p[i + 1] * 2) * .5 + Math.sin(t * 3.9 + p[i + 2] * 5) * .3 + .55; out[0] = Math.sin(world.angle) * w * n; out[2] = Math.cos(world.angle) * w * n; out[1] = w * .12 * Math.sin(t * 2.3 + p[i] * 4); }
function collide(F, P, i, r) {
  const x = P[i], y = P[i + 1], z = P[i + 2], d = worldDist(F, x, y, z, r * 2); if (d >= r) return false; const e = .004;
  let a = worldDist(F, x + e, y, z, .5) - worldDist(F, x - e, y, z, .5), b = worldDist(F, x, y + e, z, .5) - worldDist(F, x, y - e, z, .5), c = worldDist(F, x, y, z + e, .5) - worldDist(F, x, y, z - e, .5); const l = Math.hypot(a, b, c); if (l < 1e-7) return false;
  const k = Math.min(r - d, .05) / l; P[i] += a * k; P[i + 1] += b * k; P[i + 2] += c * k; return true;
}
const W = [0, 0, 0];

class Cloth {
  constructor(p, F, mat, q) {
    this.F = F; this.name = p.name || p.id || 'cloth'; const C = !!p.closed, pts = (p.top || [[-.3, 1, 0], [.3, 1, 0]]).map(a => new THREE.Vector3(...v3(a)));
    const c = new THREE.CatmullRomCurve3(pts, C, 'centripetal'), L = c.getLength(), len = cl(num(p.length, 1), .02, 20), f = q < 150 ? 22 : q < 320 ? 38 : 54, cellS = Math.max(L, len) / f;
    const nx = this.nx = cl(Math.round(L / cellS), 6, 72) + 1, ny = this.ny = cl(Math.round(len / cellS), 6, 64) + 1, n = nx * ny, ctr = new THREE.Vector3(); pts.forEach(a => ctr.addScaledVector(a, 1 / pts.length));
    const fall = new THREE.Vector3(...v3(p.fall, [0, -1, 0])).normalize(), out0 = p.out ? new THREE.Vector3(...v3(p.out)).normalize() : null, flare = num(p.flare, .15), P = this.P = new Float32Array(n * 3), wv = num(p.folds, .02), hem = p.hem || 0;
    for (let i = 0; i < nx; i++) { const u = i / (nx - 1), a = c.getPointAt(C ? u % 1 : u); let o = out0 || new THREE.Vector3(a.x - ctr.x, 0, a.z - ctr.z); if (o.lengthSq() < 1e-6) o.set(0, 0, 1); o = o.clone().normalize(); const cut = 1 - Math.abs(u - .5) * 2 * hem; for (let j = 0; j < ny; j++) { const v = j / (ny - 1), k = (j * nx + i) * 3, s = len * v * cut, fo = flare * s + wv * v * Math.sin(u * 6.2832 * num(p.waves, 6)); P[k] = a.x + fall.x * s + o.x * fo; P[k + 1] = a.y + fall.y * s + o.y * fo; P[k + 2] = a.z + fall.z * s + o.z * fo; } }
    this.r = num(p.gap, .012); this.inv = new Float32Array(n).fill(1); const pin = p.pin || 'top'; for (let i = 0; i < nx; i++) if (pin === 'top' || (pin === 'corners' && (i === 0 || i === nx - 1))) this.inv[i] = 0;
    const con = []; const add = (a, b, s) => { const x = a * 3, y = b * 3; con.push(a, b, Math.hypot(P[x] - P[y], P[x + 1] - P[y + 1], P[x + 2] - P[y + 2]), s); };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; if (i + 1 < nx) add(k, k + 1, 1); if (j + 1 < ny) add(k, k + nx, 1); if (i + 1 < nx && j + 1 < ny) { add(k, k + nx + 1, .5); add(k + 1, k + nx, .5); } if (i + 2 < nx) add(k, k + 2, .12); if (j + 2 < ny) add(k, k + 2 * nx, .12); }
    if (C) for (let j = 0; j < ny; j++) con.push(j * nx, j * nx + nx - 1, 0, 1); this.con = Float32Array.from(con);
    this.rest = P.slice(); this.Q = P.slice(); const g = this.geo = new THREE.BufferGeometry(), uv = new Float32Array(n * 2), idx = [], tile = num(mat.userData.tile, .3);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { uv[(j * nx + i) * 2] = Math.round(L / tile * 1) * i / (nx - 1) || i / (nx - 1); uv[(j * nx + i) * 2 + 1] = 1 - len / tile * j / (ny - 1); }
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i; idx.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1); }
    g.setAttribute('position', new THREE.BufferAttribute(P.slice(), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); const col = new Float32Array(n * 3).fill(1); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx);
    const m = mat.clone(); m.name = mat.name; m.side = THREE.DoubleSide; this.mesh = new THREE.Mesh(g, m); this.mesh.name = this.name; this.mesh.frustumCulled = false; this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.userData.sim = 'cloth';
    for (let i = 0; i < 3 * n; i += 3) if (this.inv[i / 3]) collide(F, P, i, this.r); this.Q.set(P);
  }
  step(dt) {
    const { P, Q, inv, con } = this, n = inv.length, g = world.gravity * dt * dt, st = world.stiff;
    for (let k = 0, i = 0; k < n; k++, i += 3) { if (!inv[k]) continue; wind(P, i, W); for (let a = 0; a < 3; a++) { const v = cl(P[i + a] - Q[i + a], -.06, .06); Q[i + a] = P[i + a]; P[i + a] += v * .985 + W[a] * dt * dt * 3 - (a === 1 ? g : 0); } }
    const G = this.grab; if (G) for (const [k, w] of G.ids) if (inv[k]) for (let a = 0; a < 3; a++) P[k * 3 + a] += (G.to[a] - P[k * 3 + a]) * w;
    for (let it = 0; it < 9; it++) for (let c = 0; c < con.length; c += 4) { const a = con[c], b = con[c + 1], wa = inv[a], wb = inv[b], w = wa + wb; if (!w) continue; const i = a * 3, j = b * 3, x = P[j] - P[i], y = P[j + 1] - P[i + 1], z = P[j + 2] - P[i + 2], l = Math.sqrt(x * x + y * y + z * z) || 1e-6, s = con[c + 3], k = (l - con[c + 2]) / l * (s < 1 ? Math.min(1, s * st) : 1) / w; P[i] += x * k * wa; P[i + 1] += y * k * wa; P[i + 2] += z * k * wa; P[j] -= x * k * wb; P[j + 1] -= y * k * wb; P[j + 2] -= z * k * wb; }
    for (let k = 0, i = 0; k < n; k++, i += 3) if (inv[k]) { if (collide(this.F, P, i, this.r)) for (let a = 0; a < 3; a++) Q[i + a] += (P[i + a] - Q[i + a]) * .55; if (P[i + 1] < .006) { P[i + 1] = .006; Q[i] += (P[i] - Q[i]) * .6; Q[i + 2] += (P[i + 2] - Q[i + 2]) * .6; } }
  }
  write() { this.geo.attributes.position.array.set(this.P); this.geo.attributes.position.needsUpdate = true; gridNormals(this.P, this.nx, this.ny, this.geo.attributes.normal.array); this.geo.attributes.normal.needsUpdate = true; }
  reset() { this.P.set(this.rest); for (let i = 0; i < this.P.length; i += 3) if (this.inv[i / 3]) collide(this.F, this.P, i, this.r); this.Q.set(this.P); this.settle(90); }
  settle(n) { for (let i = 0; i < n; i++) { world.t += 1 / 60; this.step(1 / 60); } this.write(); }
}
function gridNormals(P, nx, ny, N) { for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = (j * nx + Math.max(0, i - 1)) * 3, b = (j * nx + Math.min(nx - 1, i + 1)) * 3, c = (Math.max(0, j - 1) * nx + i) * 3, d = (Math.min(ny - 1, j + 1) * nx + i) * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[d] - P[c], vy = P[d + 1] - P[c + 1], vz = P[d + 2] - P[c + 2]; let x = vy * uz - vz * uy, y = vz * ux - vx * uz, z = vx * uy - vy * ux; const l = Math.hypot(x, y, z) || 1, k = (j * nx + i) * 3; N[k] = x / l; N[k + 1] = y / l; N[k + 2] = z / l; } }

class Hair {
  constructor(p, F, mat, q) {
    seed = 4242; this.F = F; this.name = p.name || p.id || 'hair'; const c = this.c = v3(p.center, [0, 1.6, 0]), r = this.rad = v3(p.radius, [.1, .12, .1]), region = p.region || 'scalp', len = this.len = cl(num(p.length, .3), .005, 5), S = this.S = q < 150 ? 9 : 13;
    const roots = [], nG = cl(num(p.guides, 170) | 0, 12, 320), flow = v3(p.flow, [0, -1, -.35]), hl = num(p.hairline, .5);
    const inside = d => region === 'all' ? true : region === 'beard' ? d[1] < -.05 && d[2] > -.05 && !(d[1] > -.45 && Math.abs(d[0]) < .3 && d[2] > .7) : region === 'mohawk' ? Math.abs(d[0]) < .2 && d[1] > -.35 && !(d[2] > .3 && d[1] < hl) : d[1] > (d[2] > 0 ? -.05 + (hl + .05) * Math.pow(d[2], .55) : -.05 + d[2] * .5) && !(Math.abs(d[0]) > .86 && d[1] < .12);
    if (Array.isArray(p.path) && p.path.length > 1) { const cv = new THREE.CatmullRomCurve3(p.path.map(a => new THREE.Vector3(...v3(a)))), w = num(p.width, .03); for (let i = 0; i < nG; i++) { const a = cv.getPointAt(rnd()), t = rnd() * 6.283, s = Math.sqrt(rnd()) * w, n = [Math.cos(t), .4, Math.sin(t)]; roots.push([a.x + n[0] * s, a.y, a.z + n[2] * s, ...n]); } }
    else { let tot = nG, guard = 0; while (roots.length < nG && guard++ < 6) { roots.length = 0; tot = Math.ceil(tot * 1.5); for (let i = 0; i < tot && roots.length < 400; i++) { const y = 1 - 2 * (i + .5) / tot, a = i * 2.39996, s = Math.sqrt(1 - y * y), d = [Math.cos(a) * s, y, Math.sin(a) * s]; if (inside(d)) { const l = Math.hypot(d[0] / r[0], d[1] / r[1], d[2] / r[2]); roots.push([c[0] + d[0] * r[0], c[1] + d[1] * r[1], c[2] + d[2] * r[2], d[0] / r[0] / l, d[1] / r[1] / l, d[2] / r[2] / l]); } } } }
    this.G = roots.length; const lift = num(p.lift, .5), part = num(p.part, 0), H = this.H = new Float32Array(this.G * S * 3), seg = this.segL = new Float32Array(this.G); this.N = new Float32Array(this.G * 3);
    roots.forEach((R, g) => { const l = seg[g] = len * (1 - .28 * rnd()) / (S - 1); this.N.set(R.slice(3), g * 3); let d = [R[3], R[4], R[5]], x = [R[0], R[1], R[2]]; const side = part && R[4] > .2 ? Math.sign(R[0] - c[0] - part * r[0]) * .5 : 0; for (let s = 0; s < S; s++) { H.set(x, (g * S + s) * 3); const t = Math.min(1, (s + 1) / (S * Math.max(.05, lift))); for (let a = 0; a < 3; a++) d[a] += ((flow[a] + (a === 0 && s < 4 ? side : 0)) - d[a]) * t * .6; const m = Math.hypot(...d) || 1; x = x.map((v, a) => v + d[a] / m * l); const T = Float32Array.from(x); collide(F, T, 0, .012); x = [...T]; } });
    this.rest = H.slice(); this.Q = H.slice(); this.hold = cl(num(p.hold, .25), 0, 1); this.curl = num(p.curl, .1); this.curlN = num(p.curls, 3); this.kids = Math.min(world.kidCap, q < 150 ? 12 : q < 320 ? 24 : 42); this.spread = num(p.clump, .5); this.w = num(p.thickness, .0011) * (q < 150 ? 1.9 : q < 320 ? 1.35 : 1); this.ms = Math.max(.006, Math.sqrt(4 * Math.PI * r[0] * r[2] * .55 / this.G));
    this.full = this.ribbons(this.kids, this.w, mat); this.mesh = this.full.mesh; this.mesh.name = this.name; this.mat = mat;
    if (!p.path && p.cap !== false && region !== 'beard') { const g = new THREE.SphereGeometry(1, 48, 32), P = g.attributes.position, id = g.index.array, k = []; for (let i = 0; i < id.length; i += 3) if ([0, 1, 2].every(j => inside([P.getX(id[i + j]), P.getY(id[i + j]), P.getZ(id[i + j])]))) k.push(id[i], id[i + 1], id[i + 2]); g.setIndex(k); g.scale(r[0] * 1.012, r[1] * 1.012, r[2] * 1.012); g.translate(...c); g.computeVertexNormals(); const col = new Float32Array(P.count * 3).fill(.35); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); this.cap = new THREE.Mesh(g, mat); this.cap.name = this.name + '_cap'; }
  }
  ribbons(K, w, mat) {
    const { G, S } = this, n = G * K * S * 2, g = new THREE.BufferGeometry(), idx = new Uint32Array(G * K * (S - 1) * 6), col = new Float32Array(n * 3), uv = new Float32Array(n * 2), off = new Float32Array(G * K * 4); let q = 0; seed = 777;
    for (let k = 0; k < G * K; k++) { const a = rnd() * 6.283, r = Math.sqrt(rnd()); off.set([Math.cos(a) * r, Math.sin(a) * r, rnd() * 6.283, .82 + rnd() * .18], k * 4); const sh = .62 + rnd() * .5; for (let s = 0; s < S; s++) { const v = (k * S + s) * 2, t = s / (S - 1), c = sh * (.55 + .5 * t); for (let e = 0; e < 2; e++) { col.fill(c, (v + e) * 3, (v + e) * 3 + 3); uv[(v + e) * 2] = e; uv[(v + e) * 2 + 1] = 1 - t; } if (s < S - 1) { idx.set([v, v + 2, v + 1, v + 1, v + 2, v + 3], q); q += 6; } } }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; mesh.userData.sim = 'hair'; const o = { K, w, off, mesh }; this.fill(o); return o;
  }
  fill(o) {
    const { G, S, H, N } = this, { K, w, off } = o, P = o.mesh.geometry.attributes.position.array, M = o.mesh.geometry.attributes.normal.array, ms = this.ms, cu = this.curl * .03, cn = this.curlN * 6.283;
    for (let g = 0; g < G; g++) {
      const nx = N[g * 3], ny = N[g * 3 + 1], nz = N[g * 3 + 2];
      for (let s = 0; s < S; s++) {
        const i = (g * S + s) * 3, a = s ? i - 3 : i, b = s < S - 1 ? i + 3 : i; let tx = H[b] - H[a], ty = H[b + 1] - H[a + 1], tz = H[b + 2] - H[a + 2]; const l = Math.hypot(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l;
        let ox = nx, oy = ny, oz = nz; if (s) { const q = Math.min(1, Math.max(0, s - 2) / 4), hx = H[i] - this.c[0], hz = H[i + 2] - this.c[2], hl = Math.hypot(hx, hz) || 1; ox += (hx / hl - ox) * q; oy *= 1 - q; oz += (hz / hl - oz) * q; } const dt = ox * tx + oy * ty + oz * tz; ox -= tx * dt; oy -= ty * dt; oz -= tz * dt; let m = Math.hypot(ox, oy, oz); if (m < 1e-5) { ox = tz; oy = 0; oz = -tx; m = Math.hypot(ox, oz) || 1; } ox /= m; oy /= m; oz /= m;
        const sx = ty * oz - tz * oy, sy = tz * ox - tx * oz, sz = tx * oy - ty * ox, t = s / (S - 1), sp = ms * (1 - this.spread * t), wd = w * (1 - .75 * t * t);
        for (let k = 0; k < K; k++) { const e = (g * K + k) * 4, ph = off[e + 2], c = cu * t; const A = off[e] * sp + Math.sin(ph * .3 + t * cn) * c, C = Math.abs(off[e + 1]) * Math.min(sp * .4, .008) + (Math.cos(ph * .3 + t * cn) + .4) * c, x = H[i] + sx * A + ox * C, y = H[i + 1] + sy * A + oy * C, z = H[i + 2] + sz * A + oz * C, v = ((g * K + k) * S + s) * 6, ti = off[e] * .8; P[v] = x - sx * wd; P[v + 1] = y - sy * wd; P[v + 2] = z - sz * wd; P[v + 3] = x + sx * wd; P[v + 4] = y + sy * wd; P[v + 5] = z + sz * wd; const X = ox + sx * ti, Y = oy + sy * ti, Z = oz + sz * ti, q = Math.hypot(X, Y, Z); M[v] = M[v + 3] = X / q; M[v + 1] = M[v + 4] = Y / q; M[v + 2] = M[v + 5] = Z / q; }
      }
    }
    o.mesh.geometry.attributes.position.needsUpdate = o.mesh.geometry.attributes.normal.needsUpdate = true;
  }
  step(dt) {
    const { G, S, H, Q, rest, segL } = this, g = world.gravity * dt * dt * .5;
    for (let k = 0; k < G; k++) for (let s = 1; s < S; s++) {
      const i = (k * S + s) * 3, t = s / (S - 1), h = cl(this.hold * world.stiff * (.3 * (1 - t) ** 2 + .02), 0, 1); wind(H, i, W);
      for (let a = 0; a < 3; a++) { const v = cl(H[i + a] - Q[i + a], -.05, .05); Q[i + a] = H[i + a]; H[i + a] += v * .94 + W[a] * dt * dt * 2.4 - (a === 1 ? g : 0); H[i + a] += (rest[i + a] - H[i + a]) * h; }
      if (this.grab && this.grab.set.has(k)) for (let a = 0; a < 3; a++) H[i + a] += (this.grab.to[a] - H[i + a]) * .12 * t;
      collide(this.F, H, i, .011); const x = H[i] - H[i - 3], y = H[i + 1] - H[i - 2], z = H[i + 2] - H[i - 1], f = segL[k] / (Math.hypot(x, y, z) || 1); H[i] = H[i - 3] + x * f; H[i + 1] = H[i - 2] + y * f; H[i + 2] = H[i - 1] + z * f;
    }
  }
  write() { this.fill(this.full); }
  reset() { this.H.set(this.rest); this.Q.set(this.rest); this.settle(40); }
  settle(n) { for (let i = 0; i < n; i++) { world.t += 1 / 60; this.step(1 / 60); } this.write(); }
}

return { world, Cloth, Hair }; })();
const Bull = (() => { 
// A stone bull golem written in the generator's own language. It is a starter model and the worked example Claude studies.
const R = (x, y, s, f, z0 = 0, dz = 0) => f.map(([a, b]) => [x, +(y + b * s).toFixed(3), +(z0 + a * s + b * dz).toFixed(3)]);
const SPIRAL = [[0, 1], [.8, .55], [.86, -.5], [.05, -1], [-.82, -.5], [-.84, .45], [-.1, .6], [.48, .3], [.46, -.28], [.02, -.52], [-.4, -.2], [-.36, .1], [0, .15]];
const bull = { name: 'Grove-back golem', materials: {
  stone: { surface: 'rock', color: '#a39e90', color2: '#767064' }, dark: { surface: 'rock', color: '#6f695e', color2: '#48433a' }, horn: { surface: 'bark', color: '#cd9750', color2: '#7a4a22' }, trunk: { surface: 'bark', color: '#8a562c', color2: '#4c2b14' },
  leaf: { surface: 'leaf', color: '#cdf23c', color2: '#5e9c1a' }, moss: { surface: 'leaf', color: '#bada33', color2: '#4b7413' }, ivory: { surface: 'bone', color: '#f3e4bd', color2: '#b8975e' }, eye: { surface: 'emissive', color: '#3dff5a', glow: 1.6 }, rune: { surface: 'emissive', color: '#2cf04a', glow: 1.6 }, black: { surface: 'stone', color: '#1d1913' } },
 parts: [
  { id: 'body', mat: 'dark', type: 'sculpt', shapes: [{"kind":"capsule","a":[0.0,0.82,0.4],"b":[0.0,0.8,0.08],"r":0.32,"r2":0.341,"k":0.05},{"kind":"capsule","a":[0.0,0.7,0.1],"b":[0.0,0.7,-0.24],"r":0.355,"r2":0.307,"k":0.12},{"kind":"capsule","a":[0.0,0.76,-0.26],"b":[0.0,0.75,-0.54],"r":0.292,"r2":0.249,"k":0.12},{"kind":"capsule","a":[0.0,1.02,0.22],"b":[0.0,1.03,-0.02],"r":0.256,"r2":0.256,"k":0.14},{"kind":"capsule","a":[0.0,0.97,-0.1],"b":[0.0,0.82,-0.5],"r":0.242,"r2":0.193,"k":0.12},{"kind":"capsule","a":[0.0,0.88,0.5],"b":[0.0,0.86,0.72],"r":0.241,"r2":0.179,"k":0.1},{"kind":"capsule","a":[0.0,0.76,0.52],"b":[0.0,0.74,0.66],"r":0.18,"r2":0.13,"k":0.1}] },
  { id: 'legs', mat: 'dark', type: 'sculpt', shapes: [{"kind":"capsule","a":[0.365,0.835,0.39],"b":[0.485,0.785,0.42],"r":0.19,"r2":0.165,"k":0.06,"mirror":true},{"kind":"capsule","a":[0.465,0.835,0.42],"b":[0.485,0.555,0.452],"r":0.155,"r2":0.115,"k":0.05,"mirror":true},{"kind":"capsule","a":[0.485,0.555,0.452],"b":[0.515,0.29,0.57],"r":0.118,"r2":0.135,"k":0.05,"mirror":true},{"kind":"capsule","a":[0.515,0.29,0.57],"b":[0.525,0.16,0.6],"r":0.135,"r2":0.13,"k":0.05,"mirror":true},{"kind":"capsule","a":[0.521,0.108,0.56],"b":[0.528,0.097,0.63],"r":0.149,"r2":0.137,"k":0.04,"mirror":true},{"kind":"capsule","a":[0.3,0.785,-0.52],"b":[0.35,0.635,-0.5],"r":0.2,"r2":0.19,"k":0.06,"mirror":true},{"kind":"capsule","a":[0.35,0.655,-0.5],"b":[0.385,0.5,-0.392],"r":0.185,"r2":0.125,"k":0.05,"mirror":true},{"kind":"capsule","a":[0.385,0.5,-0.392],"b":[0.385,0.33,-0.67],"r":0.12,"r2":0.105,"k":0.05,"mirror":true},{"kind":"capsule","a":[0.385,0.33,-0.67],"b":[0.395,0.13,-0.695],"r":0.11,"r2":0.115,"k":0.05,"mirror":true},{"kind":"capsule","a":[0.392,0.09,-0.735],"b":[0.397,0.081,-0.665],"r":0.124,"r2":0.114,"k":0.04,"mirror":true}] },
  { id: 'skin', mat: 'stone', type: 'boulders', on: 'body', size: [.11, .155], thick: .6, spacing: .185, region: { min: [-.6, .35, -.85], max: [.6, 1.05, .45] } },
  { id: 'chest', mat: 'stone', type: 'sculpt', shapes: [{"kind":"rock","p":[0.0,0.6,0.6],"size":[0.15,0.125,0.075],"normal":[0.0,-0.15,0.99],"up":[0.0,0.99,0.15]},{"kind":"rock","p":[0.21,0.66,0.585],"size":[0.115,0.12,0.075],"normal":[0.35,0.0,0.94],"up":[-0.07,1.0,0.02],"mirror":true},{"kind":"rock","p":[0.12,0.47,0.48],"size":[0.13,0.1,0.075],"normal":[0.18,-0.51,0.84],"up":[0.06,0.86,0.5],"mirror":true}] },
  { id: 'armour', mat: 'stone', type: 'sculpt', shapes: [{"kind":"rock","p":[0.58,0.865,0.44],"size":[0.185,0.2,0.11],"normal":[0.95,0.21,0.24],"up":[-0.2,0.98,-0.05],"mirror":true},{"kind":"rock","p":[0.485,0.92,0.55],"size":[0.15,0.14,0.1],"normal":[0.3,0.43,0.85],"up":[-0.14,0.9,-0.4],"mirror":true},{"kind":"rock","p":[0.495,0.785,0.585],"size":[0.125,0.11,0.085],"normal":[0.33,-0.09,0.94],"up":[0.03,1.0,0.09],"mirror":true},{"kind":"rock","p":[0.485,0.885,0.265],"size":[0.145,0.165,0.09],"normal":[0.28,0.19,-0.94],"up":[-0.05,0.98,0.18],"mirror":true},{"kind":"rock","p":[0.575,0.7,0.515],"size":[0.085,0.07,0.07],"normal":[0.81,-0.16,0.57],"up":[0.13,0.99,0.09],"mirror":true},{"kind":"rock","p":[0.59,0.695,0.375],"size":[0.095,0.075,0.07],"normal":[0.94,-0.19,-0.28],"up":[0.18,0.98,-0.05],"mirror":true},{"kind":"rock","p":[0.54,0.6,0.516],"size":[0.115,0.115,0.1],"normal":[0.51,0.0,0.86],"up":[0.0,1.0,0.0],"mirror":true},{"kind":"rock","p":[0.56,0.59,0.382],"size":[0.11,0.11,0.085],"normal":[0.86,0.0,-0.51],"up":[0.0,1.0,0.0],"mirror":true},{"kind":"rock","p":[0.435,0.575,0.531],"size":[0.075,0.085,0.07],"normal":[-0.45,0.0,0.89],"up":[0.0,1.0,0.0],"mirror":true},{"kind":"rock","p":[0.532,0.427,0.635],"size":[0.15,0.215,0.085],"normal":[0.32,0.23,0.92],"up":[-0.04,0.97,-0.23],"mirror":true},{"kind":"rock","p":[0.63,0.407,0.531],"size":[0.13,0.19,0.075],"normal":[0.98,0.1,0.15],"up":[-0.03,0.92,-0.4],"mirror":true},{"kind":"rock","p":[0.385,0.402,0.561],"size":[0.115,0.17,0.07],"normal":[-0.93,0.05,0.37],"up":[-0.12,0.91,-0.4],"mirror":true},{"kind":"rock","p":[0.488,0.402,0.391],"size":[0.115,0.15,0.065],"normal":[-0.1,-0.0,-1.0],"up":[-0.07,1.0,0.01],"mirror":true},{"kind":"rock","p":[0.473,0.325,0.704],"size":[0.07,0.085,0.055],"normal":[-0.28,0.19,0.94],"up":[0.05,0.98,-0.18],"mirror":true},{"kind":"rock","p":[0.622,0.31,0.689],"size":[0.07,0.085,0.055],"normal":[0.62,0.15,0.77],"up":[-0.1,0.99,-0.12],"mirror":true},{"kind":"rock","p":[0.493,0.682,-0.446],"size":[0.175,0.225,0.095],"normal":[0.99,0.12,0.05],"up":[-0.09,0.9,-0.43],"mirror":true},{"kind":"rock","p":[0.448,0.617,-0.321],"size":[0.12,0.165,0.08],"normal":[0.57,0.0,0.82],"up":[0.01,1.0,-0.01],"mirror":true},{"kind":"rock","p":[0.443,0.657,-0.601],"size":[0.115,0.17,0.07],"normal":[0.51,0.09,-0.85],"up":[-0.46,0.87,-0.19],"mirror":true},{"kind":"rock","p":[0.468,0.502,-0.511],"size":[0.1,0.085,0.07],"normal":[0.92,-0.28,-0.28],"up":[0.07,0.81,-0.58],"mirror":true},{"kind":"rock","p":[0.4,0.87,-0.47],"size":[0.12,0.1,0.07],"normal":[0.81,0.57,0.16],"up":[-0.55,0.82,-0.11],"mirror":true},{"kind":"rock","p":[0.43,0.495,-0.327],"size":[0.11,0.11,0.09],"normal":[0.45,0.0,0.89],"up":[0.0,1.0,0.0],"mirror":true},{"kind":"rock","p":[0.46,0.395,-0.531],"size":[0.095,0.095,0.06],"normal":[1.0,0.0,0.1],"up":[-0.08,0.52,0.85],"mirror":true},{"kind":"rock","p":[0.435,0.32,-0.735],"size":[0.085,0.11,0.065],"normal":[0.37,0.09,-0.92],"up":[-0.03,1.0,0.09],"mirror":true},{"kind":"rock","p":[0.465,0.27,-0.65],"size":[0.085,0.1,0.055],"normal":[0.98,0.0,0.2],"up":[0.0,1.0,0.0],"mirror":true},{"kind":"rock","p":[0.385,0.255,-0.585],"size":[0.09,0.085,0.055],"normal":[0.0,0.2,0.98],"up":[0.0,0.98,-0.2],"mirror":true}] },
  { id: 'spikes', mat: 'stone', type: 'sculpt', shapes: [[.63, .45, .44, .72, .72, .35, .06], [.65, .37, .46, .76, .56, .36, .055], [.6, .49, .55, .66, .74, .56, .055], [.56, .42, .33, .61, .64, .24, .055]].map(([a, b, c, d, e, f, r]) => ({ kind: 'shard', a: [a, b, c], b: [d, e, f], r, flat: .55, normal: [1, 0, .1], mirror: true })) },
  { id: 'fists', mat: 'stone', type: 'sculpt', res: 1, shapes: [{"kind":"rock","p":[0.4,0.084,0.743],"size":[0.075,0.086,0.092],"normal":[-0.06,0.15,0.99],"up":[0.01,0.99,-0.15],"mirror":true},{"kind":"rock","p":[0.404,0.216,0.677],"size":[0.073,0.08,0.084],"normal":[-0.05,0.41,0.91],"up":[0.02,0.91,-0.41],"mirror":true},{"kind":"rock","p":[0.541,0.084,0.761],"size":[0.075,0.086,0.092],"normal":[0.1,0.15,0.98],"up":[-0.01,0.99,-0.15],"mirror":true},{"kind":"rock","p":[0.535,0.216,0.697],"size":[0.073,0.08,0.084],"normal":[0.09,0.41,0.91],"up":[-0.04,0.91,-0.41],"mirror":true},{"kind":"rock","p":[0.675,0.084,0.715],"size":[0.075,0.086,0.092],"normal":[0.25,0.15,0.96],"up":[-0.04,0.99,-0.14],"mirror":true},{"kind":"rock","p":[0.659,0.216,0.652],"size":[0.073,0.08,0.084],"normal":[0.23,0.41,0.88],"up":[-0.1,0.91,-0.4],"mirror":true},{"kind":"rock","p":[0.688,0.086,0.546],"size":[0.086,0.09,0.065],"normal":[1.0,0.0,-0.1],"up":[0.0,1.0,0.0],"mirror":true},{"kind":"rock","p":[0.675,0.221,0.525],"size":[0.078,0.076,0.059],"normal":[0.95,0.29,-0.1],"up":[-0.29,0.96,0.03],"mirror":true},{"kind":"rock","p":[0.355,0.086,0.579],"size":[0.086,0.09,0.065],"normal":[-1.0,-0.0,0.1],"up":[0.0,1.0,0.0],"mirror":true},{"kind":"rock","p":[0.363,0.221,0.556],"size":[0.078,0.076,0.059],"normal":[-0.95,0.29,0.1],"up":[0.29,0.96,-0.03],"mirror":true},{"kind":"rock","p":[0.592,0.097,0.452],"size":[0.089,0.095,0.07],"normal":[-0.1,-0.0,-1.0],"up":[0.0,1.0,0.0],"mirror":true},{"kind":"rock","p":[0.43,0.097,0.468],"size":[0.089,0.095,0.07],"normal":[-0.1,-0.0,-1.0],"up":[0.0,1.0,0.0],"mirror":true},{"kind":"rock","p":[0.289,0.07,-0.578],"size":[0.062,0.072,0.077],"normal":[-0.08,0.15,0.99],"up":[0.01,0.99,-0.15],"mirror":true},{"kind":"rock","p":[0.293,0.18,-0.633],"size":[0.061,0.067,0.07],"normal":[-0.07,0.41,0.91],"up":[0.03,0.91,-0.41],"mirror":true},{"kind":"rock","p":[0.406,0.07,-0.56],"size":[0.062,0.072,0.077],"normal":[0.08,0.15,0.99],"up":[-0.01,0.99,-0.15],"mirror":true},{"kind":"rock","p":[0.401,0.18,-0.614],"size":[0.061,0.067,0.07],"normal":[0.07,0.41,0.91],"up":[-0.03,0.91,-0.41],"mirror":true},{"kind":"rock","p":[0.518,0.07,-0.597],"size":[0.062,0.072,0.077],"normal":[0.23,0.15,0.96],"up":[-0.04,0.99,-0.14],"mirror":true},{"kind":"rock","p":[0.506,0.18,-0.65],"size":[0.061,0.067,0.07],"normal":[0.22,0.41,0.89],"up":[-0.1,0.91,-0.4],"mirror":true},{"kind":"rock","p":[0.532,0.072,-0.738],"size":[0.072,0.075,0.054],"normal":[1.0,0.0,-0.08],"up":[0.0,1.0,0.0],"mirror":true},{"kind":"rock","p":[0.521,0.184,-0.755],"size":[0.065,0.063,0.05],"normal":[0.95,0.29,-0.08],"up":[-0.29,0.96,0.02],"mirror":true},{"kind":"rock","p":[0.253,0.072,-0.715],"size":[0.072,0.075,0.054],"normal":[-1.0,-0.0,0.08],"up":[0.0,1.0,0.0],"mirror":true},{"kind":"rock","p":[0.261,0.184,-0.734],"size":[0.065,0.063,0.05],"normal":[-0.95,0.29,0.08],"up":[0.29,0.96,-0.02],"mirror":true},{"kind":"rock","p":[0.453,0.081,-0.817],"size":[0.074,0.079,0.059],"normal":[-0.08,-0.0,-1.0],"up":[0.0,1.0,0.0],"mirror":true},{"kind":"rock","p":[0.318,0.081,-0.806],"size":[0.074,0.079,0.059],"normal":[-0.08,-0.0,-1.0],"up":[0.0,1.0,0.0],"mirror":true}] },
  { id: 'head', mat: 'stone', type: 'sculpt', res: 1.5, shapes: [{"kind":"capsule","a":[0.0,0.979,0.724],"b":[0.0,0.878,0.859],"r":0.199,"r2":0.173,"k":0.067},{"kind":"capsule","a":[0.0,0.822,0.835],"b":[0.0,0.664,0.983],"r":0.152,"r2":0.124,"k":0.067},{"kind":"capsule","a":[0.0,0.669,1.001],"b":[0.0,0.628,1.035],"r":0.116,"r2":0.11,"k":0.04},{"kind":"capsule","a":[0.088,0.68,0.861],"b":[0.086,0.591,0.976],"r":0.072,"r2":0.059,"k":0.034,"mirror":true},{"kind":"capsule","a":[0.154,0.865,0.72],"b":[0.141,0.762,0.846],"r":0.094,"r2":0.074,"k":0.054,"mirror":true},{"kind":"capsule","a":[0.08,0.767,0.981],"b":[0.181,0.835,0.896],"r":0.019,"r2":0.021,"k":0.016,"mirror":true},{"kind":"capsule","a":[0.123,0.726,0.64],"b":[0.067,0.536,0.894],"r":0.067,"r2":0.058,"k":0.027,"mirror":true},{"kind":"capsule","a":[0.0,0.615,0.746],"b":[0.0,0.518,0.914],"r":0.078,"r2":0.071,"k":0.04}].concat([{ kind: 'capsule', a: [.115, .795, .985], b: [.2, .84, .93], r: .027, r2: .026, op: 'sub', k: .012, mirror: true }, { kind: 'box', p: [0, .600, .93], size: [.36, .012, .42], rot: [30, 0, 0], round: .004, op: 'sub', k: .006 }]) },
  { id: 'face_plates', mat: 'stone', type: 'sculpt', res: 1.7, shapes: [{"kind":"rock","p":[0.118,0.891,0.97],"size":[0.118,0.048,0.062],"normal":[0.3,-0.1,0.95],"up":[-0.52,0.81,0.25],"mirror":true},{"kind":"rock","p":[0.201,0.93,0.796],"size":[0.078,0.094,0.048],"normal":[0.95,-0.02,0.32],"up":[-0.14,0.88,0.46],"mirror":true},{"kind":"rock","p":[0.19,0.786,0.79],"size":[0.07,0.08,0.046],"normal":[0.91,-0.24,0.33],"up":[0.04,0.86,0.52],"mirror":true},{"kind":"rock","p":[0.063,1.027,0.922],"size":[0.062,0.078,0.046],"normal":[0.25,0.5,0.83],"up":[0.03,0.85,-0.52],"mirror":true},{"kind":"rock","p":[0.067,0.64,1.051],"size":[0.067,0.058,0.054],"normal":[0.32,-0.3,0.9],"up":[0.0,0.95,0.32],"mirror":true},{"kind":"rock","p":[0.139,0.669,0.947],"size":[0.083,0.067,0.04],"normal":[0.94,-0.12,0.31],"up":[-0.04,0.87,0.49],"mirror":true},{"kind":"rock","p":[0.088,0.592,0.974],"size":[0.07,0.035,0.046],"normal":[0.4,-0.64,0.66],"up":[0.09,0.74,0.66],"mirror":true},{"kind":"rock","p":[0.131,0.781,0.919],"size":[0.067,0.046,0.032],"normal":[0.78,0.32,0.54],"up":[-0.51,0.83,0.24],"mirror":true},{"kind":"rock","p":[0.0,0.583,1.009],"size":[0.035,0.043,0.04],"normal":[0.0,-0.58,0.81],"up":[0.0,0.81,0.58]},{"kind":"rock","p":[0.0,0.925,0.979],"size":[0.046,0.083,0.046],"normal":[0.0,0.05,1.0],"up":[0.0,1.0,-0.05]},{"kind":"rock","p":[0.0,0.785,1.014],"size":[0.07,0.083,0.046],"normal":[0.0,0.12,0.99],"up":[0.0,0.99,-0.12]},{"kind":"rock","p":[0.0,0.679,1.064],"size":[0.08,0.043,0.04],"normal":[0.0,0.15,0.99],"up":[0.0,0.99,-0.15]}].concat([{ kind: 'capsule', a: [.058, .615, 1.085], b: [.072, .595, 1.16], r: .022, r2: .025, op: 'sub', k: .006, mirror: true }]) },
  { id: 'eyes', mat: 'eye', type: 'solid', kind: 'sphere', p: [.128, .803, .982], r: [.052, .023, .024], rot: [20, 28, 26], mirror: true },
  { id: 'horns', mat: 'horn', type: 'sculpt', res: 1.3, detail: { type: 'bark', amp: .0045, width: .034, length: .6 }, shapes: [{ kind: 'curve', mirror: true, points: [[.115, .985, .775], [.25, 1.035, .815], [.39, .985, .885], [.545, .945, .945], [.68, 1.005, .965], [.745, 1.14, .945], [.715, 1.28, .93], [.665, 1.39, .945], [.69, 1.5, .945]], rad: [.092, .094, .088, .081, .072, .058, .041, .023, .002] }, { kind: 'curve', mirror: true, k: .02, points: [[.625, .96, .96], [.755, .995, 1.005], [.835, 1.085, 1.01], [.835, 1.215, .985]], rad: [.052, .045, .028, .002] }, { kind: 'curve', mirror: true, k: .02, points: [[.33, 1.01, .855], [.35, 1.09, .845], [.315, 1.165, .835], [.255, 1.235, .85]], rad: [.05, .038, .023, .002] }] },
  { id: 'ears', mat: 'horn', type: 'sculpt', res: 1.4, shapes: [{ kind: 'shard', a: [.2, .97, .75], b: [.45, .975, .67], r: .066, flat: .4, normal: [0, .3, 1], mirror: true }] },
  { id: 'beard', mat: 'horn', type: 'sculpt', res: 1.4, detail: { type: 'bark', amp: .003, width: .02, length: .4 }, shapes: [[0, .55, .9, 0, .17, .93, .072], [.045, .55, .89, .02, .24, .9, .055], [.085, .56, .86, .04, .32, .84, .046]].map(([a, b, c, d, e, f, r]) => ({ kind: 'shard', a: [a, b, c], b: [d, e, f], r, flat: .6, normal: [a * 4, 0, 1], mirror: a > 0 })) },
  { id: 'tusks', mat: 'ivory', type: 'sculpt', res: 2, shapes: [{ kind: 'curve', mirror: true, points: [[.1, .545, .95], [.135, .575, .99], [.128, .655, 1.01]], rad: [.026, .021, .002] }] },
  { id: 'tail', mat: 'horn', type: 'sculpt', detail: { type: 'bark', amp: .004, width: .03, length: .4 }, shapes: [{ kind: 'curve', points: [[0, .93, -.7], [0, .86, -.86], [0, .72, -.98], [0, .56, -1.07], [0, .41, -1.16], [0, .3, -1.27]], rad: [.07, .055, .046, .036, .026, .006] }] },
  { id: 'tree_a', mat: 'trunk', leafMat: 'leaf', type: 'tree', p: [.19, 1.2, -.14], top: [.24, 1.43, -.17], r: .062, crowns: [[.24, 1.67, -.17, .18], [.08, 1.57, -.1, .14], [.42, 1.555, -.15, .145], [.26, 1.56, -.36, .145], [.23, 1.555, .04, .13], [.5, 1.47, -.28, .11]] },
  { id: 'tree_b', mat: 'trunk', leafMat: 'leaf', type: 'tree', p: [-.19, 1.2, .16], top: [-.215, 1.36, .17], r: .05, crowns: [[-.215, 1.54, .17, .15], [-.36, 1.455, .15, .12], [-.08, 1.455, .2, .12], [-.21, 1.45, .33, .12], [-.24, 1.455, .01, .11]] },
  { id: 'tree_c', mat: 'trunk', leafMat: 'leaf', type: 'tree', p: [.36, 1, -.48], top: [.46, 1.12, -.53], r: .035, crowns: [[.51, 1.23, -.55, .12], [.41, 1.18, -.62, .095], [.61, 1.15, -.51, .095], [.5, 1.165, -.42, .09]] },
  { id: 'tree_d', mat: 'trunk', leafMat: 'leaf', type: 'tree', p: [-.35, 1.02, -.4], top: [-.44, 1.13, -.44], r: .034, crowns: [[-.49, 1.24, -.45, .117], [-.38, 1.19, -.53, .092], [-.59, 1.165, -.43, .092], [-.47, 1.175, -.33, .088]] },
  { id: 'coat', mat: 'moss', type: 'scatter', on: ['body', 'skin', 'armour'], item: 'leaf', region: { min: [-.62, .9, -.85], max: [.62, 1.4, .66] }, up: .25, spacing: .034, size: [.085, .14], width: .5, flow: [0, -.35, -1], spread: .9, lift: .5, droop: .4, max: 760 },
  { id: 'mane', mat: 'moss', type: 'scatter', on: 'body', item: 'leaf', region: { min: [-.4, .8, .45], max: [.4, 1.2, .8] }, spacing: .045, size: [.13, .2], width: .34, flow: [0, -1, -.3], spread: .4, lift: .35 },
  { id: 'crest', mat: 'moss', type: 'scatter', on: ['head', 'face_plates'], item: 'leaf', region: { min: [-.12, .98, .6], max: [.12, 1.2, .95] }, up: .2, spacing: .035, size: [.09, .15], width: .4, flow: [0, .5, .2], spread: .8, lift: .7, jitter: .7 },
  { id: 'cuffs', mat: 'moss', type: 'scatter', on: ['armour', 'fists'], item: 'leaf', region: { min: [-.8, .25, -1], max: [.8, .36, .9] }, up: -.4, spacing: .06, size: [.07, .11], width: .42, flow: [0, -1, 0], lift: .35, max: 120 },
  { id: 'vines', mat: 'moss', type: 'solid', kind: 'tube', mirror: true, points: [[.56, .9, .955], [.57, .76, .97], [.555, .62, .96]], r: .012, r2: .003 }, { id: 'vines_b', mat: 'moss', type: 'solid', kind: 'tube', mirror: true, points: [[.62, .91, .965], [.625, .8, .98], [.615, .72, .97]], r: .009, r2: .002 },
  { id: 'rune_s', mat: 'rune', type: 'solid', kind: 'tube', snap: 'armour', mirror: true, r: .012, points: R(.72, .885, .115, SPIRAL, .46) }, { id: 'rune_h', mat: 'rune', type: 'solid', kind: 'tube', snap: 'armour', mirror: true, r: .0105, points: R(.56, .7, .1, SPIRAL, -.48) },
  { id: 'rune_a', mat: 'rune', type: 'solid', kind: 'tube', snap: 'armour', mirror: true, r: .0115, points: SPIRAL.concat([]).map(([a, b]) => [+(.55 + a * .085).toFixed(3), +(.47 + b * .1).toFixed(3), +(.72 - b * .02).toFixed(3)]) },
 ], cloth: [], hair: [] };

return { bull }; })();
const Specs = (() => { const { SURFACES } = E, { bull } = Bull;
// Starter models, and the instructions Claude follows to write new ones.
const M = (surface, color, color2, extra) => ({ surface, color, color2, ...extra });
const S = (kind, o) => ({ kind, ...o });
const cap = (a, b, r, r2, k, o) => ({ kind: 'capsule', a, b, r, r2, k, ...o });
const el = (p, r, k, o) => ({ kind: 'ellipsoid', p, r, k, ...o });
const ranger = {
  name: 'Storm ranger',
  materials: { skin: M('skin', '#c98f6e', '#a8614a'), under: M('fabric', '#4a5257', '#343b40'), leather: M('leather', '#5d3a26', '#36200f'), dark: M('leather', '#2c2422', '#1a1413'), steel: M('steel', '#a9b0b5', '#6c7379'), brass: M('gold', '#c79a4b', '#7d5520'), cape: M('fabric', '#8d2430', '#5f1520'), hair: M('hair', '#8a4a22', '#5b2c12'), eye: M('plastic', '#eee9e2', '#e2dad2'), iris: M('plastic', '#2f6f7a', '#1c4850'), black: M('plastic', '#0c0b0c', '#0c0b0c'), lip: M('skin', '#a9584d', '#8d4038') },
  parts: [
    { id: 'head', mat: 'skin', type: 'sculpt', res: 3, shapes: [
      el([0, 1.662, -.012], [.071, .088, .089], 0), el([0, 1.6, .022], [.045, .055, .056], .05), el([0, 1.554, .052], [.02, .014, .018], .04), cap([.05, 1.592, -.005], [.012, 1.556, .05], .016, .013, .03, { mirror: true }), el([.036, 1.612, .049], [.02, .015, .02], .03, { mirror: true }),
      el([.028, 1.6385, .088], [.018, .01, .015], .016, { op: 'sub', mirror: true }), cap([.01, 1.6535, .079], [.044, 1.656, .06], .0075, .006, .02, { mirror: true }),
      cap([0, 1.648, .078], [0, 1.614, .0945], .0058, .0078, .014), el([.0085, 1.6105, .0885], [.0058, .0052, .007], .007, { mirror: true }), el([.0048, 1.605, .0945], [.0028, .002, .0035], .002, { op: 'sub', mirror: true }),
      cap([.0125, 1.6385, .0755], [.027, 1.6435, .0785], .0032, .0036, .005, { mirror: true }), cap([.027, 1.6435, .0785], [.043, 1.6365, .066], .0036, .0028, .004, { mirror: true }), cap([.0135, 1.6325, .0755], [.029, 1.6275, .077], .0034, .0038, .005, { mirror: true }), cap([.029, 1.6275, .077], [.043, 1.6335, .066], .0038, .003, .004, { mirror: true }),
      el([0, 1.584, .072], [.021, .013, .014], .014), el([.071, 1.63, -.014], [.007, .024, .015], .006, { mirror: true, rot: [0, 25, -8] }), el([.076, 1.632, -.008], [.004, .014, .008], .004, { op: 'sub', mirror: true }),
      cap([0, 1.57, -.02], [0, 1.44, -.022], .042, .048, .03), cap([.026, 1.56, .012], [.008, 1.462, .024], .007, .006, .02, { mirror: true }) ] },
    { id: 'eyes', mat: 'eye', type: 'solid', kind: 'sphere', p: [.028, 1.636, .0645], r: [.0138, .0125, .0135], mirror: true },
    { id: 'iris', mat: 'iris', type: 'solid', kind: 'sphere', p: [.0282, 1.6362, .0738], r: [.0058, .0058, .0046], mirror: true },
    { id: 'pupil', mat: 'black', type: 'solid', kind: 'sphere', p: [.0283, 1.6362, .0768], r: [.0027, .0027, .0022], mirror: true },
    { id: 'lashes', mat: 'black', type: 'solid', kind: 'tube', points: [[.0135, 1.6375, .0785], [.027, 1.6418, .0822], [.0445, 1.6365, .069]], r: .0009, r2: .0007, mirror: true },
    { id: 'lips', mat: 'lip', type: 'sculpt', res: 4, shapes: [cap([.004, 1.5897, .0862], [.0215, 1.5858, .0772], .0044, .0022, .003, { mirror: true }), cap([0, 1.5812, .0858], [.0195, 1.5846, .077], .0052, .0022, .0015, { mirror: true })] },
    { id: 'brows', mat: 'hair', type: 'solid', kind: 'tube', points: [[.0125, 1.6555, .0855], [.03, 1.6615, .0785], [.047, 1.6555, .0605]], r: .0026, r2: .0012, mirror: true },
    { id: 'tunic', mat: 'under', type: 'sculpt', detail: { type: 'folds', amp: .0025, scale: 9 }, shapes: [
      el([0, 1.29, -.012], [.15, .16, .1], 0), el([0, 1.13, -.005], [.112, .13, .085], .08), el([0, .97, -.01], [.15, .1, .108], .08), cap([.05, 1.42, -.025], [.155, 1.385, -.02], .045, .055, .05, { mirror: true }),
      cap([.17, 1.375, -.02], [.265, 1.145, -.02], .054, .042, .05, { mirror: true }), cap([.265, 1.145, -.02], [.335, .94, .03], .04, .03, .03, { mirror: true }),
      cap([.078, .95, -.01], [.1, .54, .005], .088, .056, .06, { mirror: true }), cap([.1, .54, .005], [.112, .16, -.02], .054, .04, .03, { mirror: true }), el([.105, .4, -.032], [.05, .1, .05], .04, { mirror: true }) ] },
    { id: 'cuirass', mat: 'leather', type: 'sculpt', res: 1.2, shapes: [
      el([0, 1.295, -.008], [.163, .165, .113], 0), el([0, 1.13, -.002], [.122, .12, .096], .08), el([.062, 1.325, .052], [.07, .055, .055], .05, { mirror: true }), el([0, 1.5, 0], [.09, .11, .1], .02, { op: 'sub' }), el([.215, 1.36, -.01], [.07, .1, .12], .015, { op: 'sub', mirror: true }),
      cap([0, 1.36, .1], [0, 1.09, .1], .004, .004, .006, { op: 'sub' }), S('box', { p: [0, 1, 0], size: [.5, .09, .5], round: .01, op: 'sub', k: .01 }) ] },
    { id: 'trim', mat: 'brass', type: 'solid', kind: 'tube', points: [[.098, 1.442, .02], [.07, 1.4, .085], [0, 1.372, .108], [-.07, 1.4, .085], [-.098, 1.442, .02]], r: .0055 },
    { id: 'studs', mat: 'brass', type: 'solid', kind: 'sphere', p: [.018, 1.12, .1], r: [.0055, .0055, .004], mirror: true, repeat: { n: 5, step: [0, .048, .0035] } },
    { id: 'pauldron', mat: 'steel', type: 'sculpt', res: 1.4, shapes: [
      el([.192, 1.395, -.018], [.082, .066, .084], 0, { mirror: true }), el([.197, 1.36, -.018], [.076, .062, .076], .004, { op: 'sub', mirror: true }), S('box', { p: [.19, 1.31, -.02], size: [.24, .1, .24], op: 'sub', mirror: true }) ] },
    { id: 'pauldron_low', mat: 'steel', type: 'sculpt', res: 1.4, shapes: [
      el([.215, 1.345, -.018], [.076, .062, .078], 0, { mirror: true, rot: [0, 0, 18] }), el([.215, 1.318, -.018], [.071, .064, .072], .004, { op: 'sub', mirror: true, rot: [0, 0, 18] }), S('box', { p: [.2, 1.25, -.02], size: [.24, .13, .24], op: 'sub', mirror: true, rot: [0, 0, 18] }) ] },
    { id: 'pauldron_rim', mat: 'brass', type: 'solid', kind: 'torus', p: [.192, 1.362, -.018], R: .076, r: .0045, mirror: true },
    { id: 'belt', mat: 'dark', type: 'sculpt', res: 1.3, shapes: [S('cylinder', { p: [0, 1.035, -.004], r: .132, h: .045, round: .008 }), S('box', { p: [0, 1.035, -.19], size: [.4, .1, .17], op: 'sub', k: .03 }), S('box', { p: [0, 1.035, .187], size: [.4, .1, .17], op: 'sub', k: .03 })] },
    { id: 'buckle', mat: 'brass', type: 'solid', kind: 'box', p: [0, 1.035, .104], size: [.052, .05, .012], round: .005 },
    { id: 'buckle_gem', mat: 'iris', type: 'solid', kind: 'gem', p: [0, 1.035, .111], r: [.013, .016, .007] },
    { id: 'pouch', mat: 'leather', type: 'solid', kind: 'box', p: [-.128, .985, .04], size: [.07, .08, .045], round: .014, rot: [0, -50, 0] },
    { id: 'bracer', mat: 'leather', type: 'sculpt', res: 1.5, shapes: [cap([.277, 1.11, -.012], [.328, .96, .026], .047, .038, 0, { mirror: true }), cap([.277, 1.11, .036], [.328, .96, .063], .008, .007, .01, { mirror: true }), S('sphere', { p: [.262, 1.16, -.02], r: .05, op: 'sub', k: .006, mirror: true })] },
    { id: 'gloves', mat: 'dark', type: 'sculpt', res: 2.2, shapes: [
      cap([.332, .95, .028], [.343, .915, .037], .032, .028, .01, { mirror: true }), el([.352, .885, .047], [.02, .038, .036], .025, { mirror: true }),
      cap([.36, .86, .072], [.358, .815, .082], .0095, .0085, .008, { mirror: true }), cap([.358, .815, .082], [.346, .782, .078], .0085, .0072, .004, { mirror: true }), cap([.362, .855, .054], [.361, .806, .06], .0098, .0088, .008, { mirror: true }), cap([.361, .806, .06], [.347, .77, .057], .0088, .0074, .004, { mirror: true }),
      cap([.361, .856, .036], [.359, .81, .038], .0095, .0085, .008, { mirror: true }), cap([.359, .81, .038], [.346, .778, .037], .0085, .0072, .004, { mirror: true }), cap([.357, .862, .02], [.354, .823, .018], .0085, .0075, .008, { mirror: true }), cap([.354, .823, .018], [.344, .797, .018], .0075, .0065, .004, { mirror: true }), cap([.34, .895, .075], [.326, .862, .1], .0115, .009, .012, { mirror: true }) ] },
    { id: 'boots', mat: 'dark', type: 'sculpt', res: 1.4, shapes: [
      cap([.104, .44, -.008], [.112, .12, -.02], .068, .05, 0, { mirror: true }), el([.107, .36, -.035], [.056, .09, .056], .04, { mirror: true }), el([.114, .06, .0], [.045, .055, .07], .05, { mirror: true }), el([.12, .045, .09], [.046, .04, .085], .05, { mirror: true }), S('box', { p: [.12, .008, .05], size: [.13, .03, .4], op: 'sub', k: .004, mirror: true }), S('cylinder', { p: [.104, .475, -.008], r: .09, h: .05, op: 'sub', k: .004, mirror: true }) ] },
    { id: 'soles', mat: 'leather', type: 'sculpt', res: 1.5, shapes: [S('box', { p: [.12, .014, .055], size: [.092, .024, .24], round: .011, mirror: true }), S('box', { p: [.115, .02, -.04], size: [.082, .036, .075], round: .01, k: .02, mirror: true })] },
    { id: 'boot_cuff', mat: 'leather', type: 'solid', kind: 'torus', p: [.104, .443, -.008], R: .066, r: .01, mirror: true },
    { id: 'knee', mat: 'steel', type: 'sculpt', res: 1.6, shapes: [el([.1, .54, .032], [.048, .062, .042], 0, { mirror: true }), cap([.1, .59, .072], [.1, .49, .07], .007, .004, .012, { mirror: true })] },
    { id: 'clasp', mat: 'brass', type: 'solid', kind: 'cylinder', p: [.098, 1.44, .032], r: .02, h: .012, rot: [70, 0, -25], mirror: true, round: .004 },
    { id: 'quiver_strap', mat: 'dark', type: 'solid', kind: 'tube', points: [[.1, 1.43, .02], [.045, 1.35, .11], [-.045, 1.2, .115], [-.115, 1.08, .055]], r: .011, flat: 1 },
  ],
  cloth: [{ id: 'cape', mat: 'cape', top: [[-.165, 1.442, -.04], [-.14, 1.455, -.085], [-.07, 1.468, -.105], [0, 1.47, -.112], [.07, 1.468, -.105], [.14, 1.455, -.085], [.165, 1.442, -.04]], length: 1.24, flare: .24, folds: .055, waves: 6, gap: .016 },
    { id: 'skirt', mat: 'under', closed: true, top: [[0, 1.022, .118], [.12, 1.022, .06], [.137, 1.022, -.03], [.07, 1.022, -.11], [-.07, 1.022, -.11], [-.137, 1.022, -.03], [-.12, 1.022, .06]], length: .34, flare: .32, folds: .02, waves: 9, gap: .012 }],
  hair: [{ id: 'hair', mat: 'hair', center: [0, 1.662, -.012], radius: [.075, .092, .093], length: .36, lift: .14, flow: [0, -.8, -.9], hairline: .6, part: .15, curl: .3, curls: 2, clump: .45, hold: .4, guides: 240 }],
};
const cottage = {
  name: 'Lantern cottage',
  materials: { plaster: M('plaster', '#d9c9a8', '#a58d68'), beam: M('wood', '#5a3a24', '#301c10'), roof: M('shingles', '#5d4650', '#7c5a4c'), stone: M('stone', '#8f8a82', '#5d5a55'), ground: M('ground', '#5a4630', '#6f6a45'), moss: M('moss', '#5f7d2c', '#33491a'), glow: M('emissive', '#ffb45a', '#ff9a3c', { glow: 1.6 }), iron: M('rust', '#4a4744', '#7a4525'), door: M('planks', '#7a4a2a', '#4a2a16') },
  parts: [
    { id: 'island', mat: 'ground', type: 'sculpt', detail: { type: 'fbm', amp: .07, scale: 2.2 }, shapes: [el([0, -.42, 0], [3.1, .5, 2.7], 0), el([.3, -1, 0], [2.1, .8, 1.8], .6)] },
    { id: 'moss', mat: 'moss', type: 'sculpt', detail: { type: 'fbm', amp: .05, scale: 6 }, shapes: [el([1.9, -.02, 1.2], [.8, .1, .6], 0), el([-2, -.03, .6], [.7, .1, .9], .2), el([-1.2, -.02, -1.6], [1, .1, .5], .2)] },
    { id: 'plinth', mat: 'stone', type: 'sculpt', detail: { type: 'cracks', amp: .03, scale: 4 }, shapes: [S('box', { p: [0, .16, 0], size: [2.9, .42, 2.3], round: .06 }), S('box', { p: [.45, .12, 1.4], size: [1.1, .22, .6], round: .05 }), S('box', { p: [.45, .04, 1.75], size: [.95, .16, .5], round: .05 })] },
    { id: 'walls', mat: 'plaster', type: 'sculpt', detail: { type: 'fbm', amp: .012, scale: 5 }, shapes: [S('box', { p: [0, 1.2, 0], size: [2.6, 1.9, 2], round: .03 }), S('box', { p: [0, 2.15, 0], size: [2.6, 1.46, 1.46], rot: [45, 0, 0], round: .02 }), S('box', { p: [.45, .95, 1.02], size: [.72, 1.35, .22], op: 'sub' }), S('box', { p: [-.65, 1.3, 1.02], size: [.62, .66, .2], op: 'sub' }), S('box', { p: [1.3, 1.35, .1], size: [.2, .6, .7], op: 'sub' }), S('box', { p: [-1.3, 1.35, 0], size: [.2, .6, .7], op: 'sub' })] },
    { id: 'glass', mat: 'glow', type: 'solid', kind: 'box', p: [-.65, 1.3, .935], size: [.6, .64, .03] }, { id: 'glass_side', mat: 'glow', type: 'solid', kind: 'box', p: [1.215, 1.35, .1], size: [.03, .58, .68] }, { id: 'glass_side2', mat: 'glow', type: 'solid', kind: 'box', p: [-1.215, 1.35, 0], size: [.03, .58, .68] },
    { id: 'mullion_v', mat: 'beam', type: 'solid', kind: 'box', p: [-.92, 1.3, .98], size: [.05, .72, .07], repeat: { n: 3, step: [.27, 0, 0] } }, { id: 'mullion_h', mat: 'beam', type: 'solid', kind: 'box', p: [-.65, .97, .98], size: [.72, .05, .08], repeat: { n: 3, step: [0, .33, 0] } },
    { id: 'mullion_side', mat: 'beam', type: 'solid', kind: 'box', p: [1.27, 1.35, -.2], size: [.07, .68, .05], repeat: { n: 3, step: [0, 0, .3] }, mirror: true }, { id: 'sill_side', mat: 'beam', type: 'solid', kind: 'box', p: [1.28, 1.05, .08], size: [.09, .05, .82], repeat: { n: 3, step: [0, .3, 0] }, mirror: true },
    { id: 'door', mat: 'door', type: 'solid', kind: 'box', p: [.45, .95, .95], size: [.7, 1.32, .06] }, { id: 'hinges', mat: 'iron', type: 'solid', kind: 'box', p: [.33, .62, .99], size: [.42, .05, .02], repeat: { n: 2, step: [0, .68, 0] } }, { id: 'ring', mat: 'iron', type: 'solid', kind: 'torus', p: [.69, .92, 1.0], R: .05, r: .01, rot: [90, 0, 0] },
    { id: 'door_frame', mat: 'beam', type: 'solid', kind: 'box', p: [.45, .96, 1.02], size: [.1, 1.44, .12], jitter: .012, repeat: { n: 2, step: [.8, 0, 0] } , scale: 1 }, { id: 'lintel', mat: 'beam', type: 'solid', kind: 'box', p: [.45, 1.68, 1.03], size: [1.04, .13, .14] },
    { id: 'posts', mat: 'beam', type: 'solid', kind: 'box', p: [1.29, 1.23, 1], size: [.15, 1.84, .15], mirror: true, repeat: { n: 2, step: [0, 0, -2] } }, { id: 'rail', mat: 'beam', type: 'solid', kind: 'box', p: [0, 2.12, 1.01], size: [2.78, .14, .13], repeat: { n: 2, step: [0, 0, -2.02] } },
    { id: 'brace', mat: 'beam', type: 'solid', kind: 'box', p: [-1.1, .9, 1.01], size: [.09, .95, .07], rot: [0, 0, -28] }, { id: 'gable_post', mat: 'beam', type: 'solid', kind: 'box', p: [1.31, 2.6, 0], size: [.1, .95, .12], mirror: true }, { id: 'gable_beam', mat: 'beam', type: 'solid', kind: 'box', p: [1.31, 2.15, 0], size: [.1, .13, 2.05], mirror: true },
    { id: 'roof_f', mat: 'roof', type: 'solid', kind: 'box', p: [-1.62, 1.98, 1.3], size: [.205, .035, .27], rot: [45, 0, 0], round: .01, jitter: .035, repeat: { n: 16, n2: 9, step: [.212, 0, 0], step2: [0, .155, -.15], stagger: true } },
    { id: 'roof_b', mat: 'roof', type: 'solid', kind: 'box', p: [-1.62, 1.98, -1.3], size: [.205, .035, .27], rot: [-45, 0, 0], round: .01, jitter: .035, repeat: { n: 16, n2: 9, step: [.212, 0, 0], step2: [0, .155, .15], stagger: true } },
    { id: 'roof_base', mat: 'beam', type: 'solid', kind: 'box', p: [0, 2.6, .67], size: [3.3, .05, 1.92], rot: [45, 0, 0] }, { id: 'roof_base2', mat: 'beam', type: 'solid', kind: 'box', p: [0, 2.6, -.67], size: [3.3, .05, 1.92], rot: [-45, 0, 0] },
    { id: 'ridge', mat: 'beam', type: 'solid', kind: 'tube', points: [[-1.75, 3.32, 0], [-.6, 3.29, .01], [.6, 3.3, -.01], [1.8, 3.33, 0]], r: .085 },
    { id: 'chimney', mat: 'stone', type: 'solid', kind: 'box', p: [.72, 2.62, -.72], size: [.2, .12, .15], round: .03, jitter: .06, repeat: { radial: true, n: 9, n2: 10, center: [.95, 0, -.72], step2: [0, .125, 0], stagger: true } }, { id: 'chimney_cap', mat: 'stone', type: 'solid', kind: 'cylinder', p: [.95, 3.86, -.72], r: .36, h: .1, round: .03 },
    { id: 'lamp_arm', mat: 'iron', type: 'solid', kind: 'tube', points: [[1.05, 1.62, 1.08], [1.08, 1.75, 1.25], [1.1, 1.72, 1.4], [1.1, 1.64, 1.42]], r: .016 }, { id: 'lamp', mat: 'glow', type: 'solid', kind: 'cylinder', p: [1.1, 1.5, 1.42], r: .06, h: .14, sides: 6 }, { id: 'lamp_cap', mat: 'iron', type: 'solid', kind: 'cylinder', p: [1.1, 1.6, 1.42], r: .1, r2: .02, h: .08, sides: 6 }, { id: 'lamp_base', mat: 'iron', type: 'solid', kind: 'cylinder', p: [1.1, 1.42, 1.42], r: .08, h: .025, sides: 6 },
    { id: 'rocks', mat: 'stone', type: 'sculpt', detail: { type: 'ridged', amp: .05, scale: 2.5 }, shapes: [el([-1.9, .1, 1.5], [.32, .24, .26], 0), el([-2.2, .05, 1.25], [.2, .15, .2], .05), el([2.35, .08, -.7], [.3, .26, .34], 0), el([1.75, .02, 1.6], [.16, .13, .15], 0)] },
    { id: 'fence', mat: 'beam', type: 'solid', kind: 'box', p: [1.45, .34, 1.75], size: [.1, .75, .06], jitter: .09, repeat: { n: 5, step: [.2, 0, -.16] } }, { id: 'fence_rail', mat: 'beam', type: 'solid', kind: 'tube', points: [[1.4, .5, 1.84], [1.85, .47, 1.46], [2.32, .5, 1.12]], r: .03 },
  ],
  cloth: [{ id: 'banner', mat: 'banner', top: [[-1.72, 2.02, 1.28], [-1.42, 2.02, 1.28]], length: .8, flare: 0, folds: .01, out: [0, 0, 1] }], hair: [],
};
cottage.materials.banner = M('fabric', '#b23a2e', '#7d211b'); cottage.parts.push({ id: 'banner_rod', mat: 'iron', type: 'solid', kind: 'tube', points: [[-1.25, 2.03, 1.28], [-1.85, 2.03, 1.28]], r: .015 });
const drake = {
  name: 'Marsh drake',
  materials: { hide: M('scales', '#3f7a5c', '#1f3f3a'), belly: M('scales', '#d3b77a', '#9b7a45'), horn: M('bone', '#e2d3b4', '#8b7350'), eye: M('emissive', '#ffc23d', '#ff9b20', { glow: 1.1 }), black: M('plastic', '#0b0a0a'), wing: M('leather', '#a34a3c', '#6d2a28'), claw: M('bone', '#2d2826', '#151211'), mane: M('hair', '#c8553a', '#8a2f22'), mouth: M('skin', '#7a2f35', '#54191f') },
  parts: [
    { id: 'body', mat: 'hide', type: 'sculpt', detail: { type: 'fbm', amp: .003, scale: 22 }, shapes: [
      el([0, .74, -.05], [.21, .23, .4], 0), el([0, .8, .22], [.19, .21, .22], .15), el([0, .72, -.38], [.17, .18, .22], .15), cap([0, .88, .32], [0, 1.12, .55], .13, .095, .12), cap([0, 1.12, .55], [0, 1.36, .62], .095, .08, .06),
      el([0, 1.42, .66], [.1, .09, .13], .06), cap([0, 1.4, .74], [0, 1.365, .95], .068, .045, .05), el([.04, 1.39, .955], [.018, .014, .016], .015, { mirror: true }), cap([.055, 1.47, .72], [.06, 1.478, .62], .022, .03, .03, { mirror: true }), cap([0, 1.345, .7], [0, 1.31, .92], .046, .026, .02), el([.042, 1.398, .97], [.006, .005, .008], .004, { op: 'sub', mirror: true }), el([.078, 1.44, .74], [.016, .02, .026], .012, { op: 'sub', mirror: true }),
      cap([0, .7, -.5], [0, .5, -.9], .13, .09, .12), cap([0, .5, -.9], [.1, .3, -1.3], .09, .06, .05), cap([.1, .3, -1.3], [.32, .2, -1.6], .06, .035, .04), cap([.32, .2, -1.6], [.6, .22, -1.72], .035, .008, .03),
      el([.17, .72, .25], [.09, .15, .12], .06, { mirror: true }), cap([.2, .66, .26], [.25, .4, .18], .075, .05, .05, { mirror: true }), cap([.25, .4, .18], [.25, .12, .28], .048, .036, .03, { mirror: true }), el([.25, .06, .33], [.06, .045, .08], .04, { mirror: true }),
      el([.17, .68, -.36], [.1, .19, .17], .07, { mirror: true }), cap([.22, .62, -.34], [.26, .4, -.2], .095, .055, .05, { mirror: true }), cap([.26, .4, -.2], [.26, .2, -.48], .052, .034, .03, { mirror: true }), cap([.26, .2, -.48], [.26, .07, -.38], .034, .036, .03, { mirror: true }), el([.26, .055, -.32], [.06, .042, .085], .04, { mirror: true }),
      cap([.12, .95, .12], [.36, 1.22, -.02], .05, .034, .05, { mirror: true }) ] },
    { id: 'belly', mat: 'belly', type: 'sculpt', shapes: [el([0, .68, -.05], [.165, .205, .38], 0), el([0, .76, .27], [.15, .19, .2], .1), cap([0, .86, .4], [0, 1.1, .615], .085, .066, .08), cap([0, 1.1, .615], [0, 1.31, .685], .066, .05, .05)] },
    { id: 'eyes', mat: 'eye', type: 'solid', kind: 'sphere', p: [.07, 1.438, .74], r: [.02, .021, .024], mirror: true }, { id: 'pupils', mat: 'black', type: 'solid', kind: 'sphere', p: [.0855, 1.438, .749], r: [.006, .017, .005], mirror: true, rot: [0, 25, 0] },
    { id: 'gum', mat: 'mouth', type: 'sculpt', res: 1.6, shapes: [cap([0, 1.35, .72], [0, 1.334, .925], .05, .03, 0)] },
    { id: 'teeth', mat: 'horn', type: 'solid', kind: 'cylinder', p: [.043, 1.338, .8], r: .001, r2: .007, h: .03, mirror: true, repeat: { n: 6, step: [-.0035, -.0012, .025] } },
    { id: 'horns', mat: 'horn', type: 'solid', kind: 'tube', points: [[.055, 1.49, .62], [.1, 1.56, .52], [.14, 1.6, .38], [.15, 1.68, .26]], r: .03, r2: .004, mirror: true }, { id: 'horns_small', mat: 'horn', type: 'solid', kind: 'tube', points: [[.085, 1.41, .6], [.14, 1.42, .53], [.17, 1.45, .45]], r: .018, r2: .003, mirror: true }, { id: 'nose_horn', mat: 'horn', type: 'solid', kind: 'tube', points: [[0, 1.4, .93], [0, 1.45, .945], [0, 1.48, .92]], r: .014, r2: .002 },
    { id: 'tail_spikes', mat: 'horn', type: 'solid', kind: 'cylinder', p: [0, .9, -.5], r: .026, r2: .002, h: .1, rot: [-35, 0, 0], repeat: { n: 5, step: [.004, -.065, -.1] } },
    { id: 'claws_f', mat: 'claw', type: 'solid', kind: 'tube', points: [[.215, .055, .385], [.21, .05, .43], [.21, .012, .455]], r: .016, r2: .002, mirror: true, repeat: { n: 3, step: [.036, 0, .004] } }, { id: 'claws_b', mat: 'claw', type: 'solid', kind: 'tube', points: [[.225, .05, -.255], [.22, .045, -.21], [.22, .012, -.185]], r: .016, r2: .002, mirror: true, repeat: { n: 3, step: [.036, 0, .004] } },
    { id: 'wing_bones', mat: 'hide', type: 'sculpt', res: 1.2, shapes: [cap([.34, 1.2, -.01], [.62, 1.62, -.1], .034, .024, 0, { mirror: true }), cap([.62, 1.62, -.1], [1.25, 1.7, -.3], .024, .008, .015, { mirror: true }), cap([.62, 1.62, -.1], [1.12, 1.16, -.42], .017, .006, .012, { mirror: true }), cap([.62, 1.62, -.1], [.78, .92, -.5], .017, .006, .012, { mirror: true })] },
    { id: 'wing_claw', mat: 'horn', type: 'solid', kind: 'tube', points: [[.62, 1.63, -.09], [.64, 1.7, -.05], [.68, 1.73, -.01]], r: .016, r2: .002, mirror: true },
  ],
  cloth: [{ id: 'wing_l', mat: 'wing', top: [[.3, 1.15, -.03], [.62, 1.62, -.1], [.93, 1.66, -.2], [1.25, 1.7, -.3]], length: .74, fall: [-.15, -.85, -.45], flare: 0, folds: .025, waves: 3, out: [0, .3, -1], hem: .3, gap: .012 }, { id: 'wing_r', mat: 'wing', top: [[-.3, 1.15, -.03], [-.62, 1.62, -.1], [-.93, 1.66, -.2], [-1.25, 1.7, -.3]], length: .74, fall: [.15, -.85, -.45], flare: 0, folds: .025, waves: 3, out: [0, .3, -1], hem: .3, gap: .012 }],
  hair: [{ id: 'mane', mat: 'mane', path: [[0, 1.5, .58], [0, 1.36, .5], [0, 1.18, .43], [0, 1.0, .28], [0, .97, .08], [0, .94, -.15]], width: .03, length: .2, lift: .35, flow: [0, -.5, -1], guides: 120, clump: .75, hold: .5, thickness: .002, center: [0, 1.1, .6] }],
};
const hound = {
  name: 'Bramble hound',
  materials: { bark: M('bark', '#a87646', '#5f3b1e'), dark: M('bark', '#6d5a44', '#3d3529'), spine: M('bark', '#8a5a35', '#40230f'), leaf: M('leaf', '#a5dc2c', '#37730f'), leaf2: M('leaf', '#cfa23a', '#6f5a14'), claw: M('bone', '#ecd6a4', '#a07c48'), nose: M('leather', '#2c1d15', '#150d09'), eye: M('emissive', '#3dff5a', '#3dff5a', { glow: 1.6 }), rune: M('emissive', '#2cf04a', '#2cf04a', { glow: 1.5 }) },
  parts: [
    { id: 'body', mat: 'bark', type: 'sculpt', detail: { type: 'bark', amp: .011, width: .055, length: .34 }, shapes: [
      cap([0, .615, .2], [0, .6, .02], .215, .2, .05), cap([0, .6, .02], [0, .6, -.25], .2, .152, .1), cap([0, .6, -.25], [0, .6, -.52], .152, .168, .1), cap([0, .71, .18], [0, .68, -.1], .125, .12, .1), cap([0, .57, .33], [0, .6, .56], .155, .115, .1), cap([0, .64, .4], [0, .67, .64], .115, .095, .08),
      cap([.18, .71, .24], [.225, .56, .26], .115, .122, .06, { mirror: true }), cap([.225, .58, .26], [.25, .4, .19], .11, .086, .06, { mirror: true }), cap([.25, .4, .19], [.262, .185, .27], .084, .066, .045, { mirror: true }), cap([.262, .185, .27], [.272, .07, .33], .066, .066, .045, { mirror: true }),
      cap([.165, .65, -.52], [.21, .5, -.48], .125, .126, .06, { mirror: true }), cap([.2, .54, -.5], [.225, .39, -.43], .125, .084, .06, { mirror: true }), cap([.225, .39, -.43], [.232, .26, -.72], .082, .057, .045, { mirror: true }), cap([.232, .26, -.72], [.24, .07, -.7], .057, .06, .04, { mirror: true }),
      cap([0, .63, -.6], [0, .5, -.8], .125, .1, .06), cap([0, .5, -.8], [0, .42, -1.01], .1, .084, .03), cap([0, .42, -1.01], [0, .46, -1.22], .084, .068, .03), cap([0, .46, -1.22], [0, .62, -1.34], .068, .056, .03), cap([0, .62, -1.34], [0, .8, -1.33], .056, .042, .03), cap([0, .8, -1.33], [0, .94, -1.2], .042, .026, .03), cap([0, .94, -1.2], [0, 1.02, -1.03], .026, .006, .02),
      S('shard', { a: [.29, .39, .14], b: [.33, .55, .0], r: .045, normal: [1, 0, -.4], k: .012, mirror: true }), S('shard', { a: [.3, .32, .16], b: [.33, .42, .02], r: .036, normal: [1, 0, -.4], k: .012, mirror: true }), S('shard', { a: [.29, .66, .23], b: [.31, .78, .06], r: .052, normal: [1, .3, 0], k: .012, mirror: true }), S('shard', { a: [.3, .56, .28], b: [.31, .4, .25], r: .05, normal: [1, .1, .2], k: .012, mirror: true }), S('shard', { a: [.28, .57, -.48], b: [.3, .4, -.5], r: .052, normal: [1, 0, 0], k: .012, mirror: true }), S('shard', { a: [.24, .26, -.75], b: [.25, .34, -.84], r: .032, normal: [1, .2, -.3], k: .012, mirror: true }) ] },
    { id: 'belly', mat: 'dark', type: 'sculpt', detail: { type: 'bark', amp: .006, width: .06, length: .3 }, shapes: [cap([0, .56, .2], [0, .57, -.35], .19, .13, 0)] },
    { id: 'paws', mat: 'bark', type: 'sculpt', res: 1.6, detail: { type: 'bark', amp: .004, width: .03, length: .14 }, shapes: [].concat(...[[.275, .34, 1], [.245, -.68, .95]].map(([x, z, s]) => [cap([x, .055, z - .055], [x, .048, z + .05], .078 * s, .074 * s, .02, { mirror: true }), ...[-1.5, -.5, .5, 1.5].flatMap(t => { const X = x + t * .05, Z = z + .045 - .01 * Math.abs(t), L = .1 - .012 * Math.abs(t); return [cap([X, .052, Z], [X + t * .006, .074, Z + L * .55], .036, .037, .018, { mirror: true }), cap([X + t * .006, .074, Z + L * .55], [X + t * .011, .034, Z + L], .037, .031, .012, { mirror: true })]; })])) },
    ...[[.275, .34], [.245, -.68]].map(([x, z], i) => ({ id: 'claws_' + i, mat: 'claw', type: 'sculpt', res: 2.5, shapes: [-1.5, -.5, .5, 1.5].flatMap(t => { const X = x + t * .061, Z = z + .145 - .02 * Math.abs(t); return [cap([X, .045, Z], [X + t * .004, .05, Z + .045], .021, .017, 0, { mirror: true }), cap([X + t * .004, .05, Z + .045], [X + t * .006, .006, Z + .085], .017, .002, .008, { mirror: true })]; }) })),
    { id: 'head', mat: 'bark', type: 'sculpt', res: 1.7, detail: { type: 'bark', amp: .0045, width: .042, length: .24 }, shapes: [
      cap([0, .7, .6], [0, .64, .76], .128, .105, 0), cap([0, .655, .75], [0, .515, .99], .064, .04, .045), cap([0, .59, .82], [0, .5, .99], .064, .05, .035), cap([.05, .6, .74], [.028, .488, .98], .056, .033, .035, { mirror: true }), cap([.085, .635, .64], [.08, .575, .76], .07, .05, .045, { mirror: true }),
      cap([.026, .632, .86], [.108, .69, .78], .025, .027, .018, { mirror: true }), cap([.108, .69, .78], [.148, .77, .66], .027, .022, .02, { mirror: true }), cap([.052, .57, .87], [.112, .62, .8], .015, .018, .014, { mirror: true }), cap([.068, .608, .862], [.13, .65, .785], .0185, .017, .008, { op: 'sub', mirror: true }),
      S('box', { p: [0, .503, .925], size: [.3, .013, .3], rot: [24, 0, 0], round: .004, op: 'sub', k: .006 }), cap([.055, .515, .74], [.02, .415, .955], .04, .024, .02, { mirror: true }),
      S('shard', { a: [.092, .72, .66], b: [.185, .99, .52], r: .066, normal: [.8, .1, .6], flat: .4, k: .02, mirror: true }), cap([.125, .8, .655], [.152, .88, .605], .032, .018, .006, { op: 'sub', mirror: true }),
      ...[[.2, .75, .47, .69, .04], [.25, .67, .5, .64, .042], [.24, .58, .53, .6, .04], [.19, .5, .58, .55, .034], [.13, .46, .63, .52, .028]].map(([x, y, z, y0, r]) => S('shard', { a: [.105, y0, .7], b: [x, y, z], r, normal: [1, .1, .35], k: .01, mirror: true })) ] },
    { id: 'nose', mat: 'nose', type: 'solid', kind: 'sphere', p: [0, .52, 1.02], r: [.038, .029, .03] }, { id: 'eyes', mat: 'eye', type: 'solid', kind: 'sphere', p: [.093, .629, .808], r: [.036, .017, .02], rot: [0, 32, 30], mirror: true },
    { id: 'teeth_top', mat: 'claw', type: 'sculpt', res: 3, shapes: [[.043, .495, .985, .045, .01], [.048, .503, .955, .024, .007], [.052, .512, .925, .026, .007], [.058, .522, .895, .025, .007], [.064, .532, .865, .022, .007], [.07, .542, .835, .02, .006]].map(([x, y, z, l, r]) => cap([x, y, z], [x, y - l, z - .004], r, .001, 0, { mirror: true })) },
    { id: 'spines', mat: 'spine', type: 'sculpt', res: 1.3, detail: { type: 'bark', amp: .003, width: .026, length: .5 }, shapes: [[0, .75, .6, 0, .93, .49, .03], [0, .76, .48, 0, 1.05, .32, .038], [0, .79, .32, 0, 1.17, .1, .05], [0, .82, .12, 0, 1.17, -.14, .05], [0, .81, -.08, 0, 1.11, -.35, .047], [0, .77, -.28, 0, 1.01, -.56, .042], [0, .73, -.46, 0, .88, -.72, .035], [.12, .77, .22, .235, 1.06, .01, .036], [.13, .76, 0, .245, 1, -.23, .035], [.11, .73, -.22, .21, .92, -.46, .031], [.18, .7, .14, .375, .86, -.03, .032], [.16, .65, -.08, .345, .78, -.27, .03]].map(([a, b, c, d, e, f, r]) => S('shard', { a: [a, b, c], b: [d, e, f], r, flat: .85, normal: [0, 1, .4], bend: -.09, k: .004, mirror: a > 0 })) },
    { id: 'fur', mat: 'leaf', type: 'scatter', on: 'body', item: 'leaf', region: { min: [-.4, .665, -.7], max: [.4, 1, .62] }, up: .12, spacing: .046, size: [.21, .3], width: .35, flow: [0, -.1, -1], spread: .45, lift: .2, droop: .25 }, { id: 'fur_gold', mat: 'leaf2', type: 'scatter', on: 'body', item: 'leaf', region: { min: [-.4, .66, -.65], max: [.4, .8, .5] }, up: -.1, spacing: .15, size: [.19, .24], width: .33, flow: [0, -.1, -1], spread: .5, lift: .3 },
    { id: 'tail_leaves', mat: 'leaf', type: 'scatter', on: 'body', item: 'leaf', region: { min: [-.2, .3, -1.5], max: [.2, 1.05, -.75] }, spacing: .1, size: [.13, .18], width: .36, flow: [0, .5, -.6], lift: .5 }, { id: 'crown', mat: 'leaf', type: 'scatter', on: 'head', item: 'leaf', region: { min: [-.05, .69, .55], max: [.05, .85, .83] }, up: .3, spacing: .045, size: [.13, .17], width: .34, flow: [0, .3, -1], lift: .12 },
    ...[[.36, .6, .26, 'rune_f', .085], [.35, .56, -.47, 'rune_h', .075]].map(([x, y, z, id, s]) => ({ id, mat: 'rune', type: 'solid', kind: 'tube', snap: 'body', mirror: true, r: s * .085, points: [[0, 1], [.74, .08], [0, -1], [-.74, .08], [-.1, .6], [.42, .05], [0, -.52], [-.36, .03], [0, .24], [.1, 0]].map(([a, b]) => [x, y + b * s, z + a * s]) })),
  ], cloth: [], hair: [],
};

const PRESETS = { ranger, cottage, drake, hound, bull };

const r2 = o => JSON.parse(JSON.stringify(o, (k, v) => typeof v === 'number' ? +v.toFixed(3) : v));
const mini = { name: 'Knight', materials: { skin: ranger.materials.skin }, parts: [ranger.parts[0], ranger.parts[1], ranger.parts[5]], cloth: [ranger.cloth[0]], hair: ranger.hair };
const GUIDE = `You are the modelling core of a 3D asset engine. You turn a request into a JSON model spec that the engine meshes. Think like a senior character/prop artist: strong silhouette, correct proportions, big-medium-small detail, separate parts for separate materials.
UNITS: work in sculpting units. Whatever the real size, the longest side of the model must be about 2.2 units, because the engine's detail is tuned for that. Add a top-level "scale" = real metres per unit (a 6 m tall giant modelled 1.8 units tall has "scale":3.33). Never write coordinates in real metres for big or tiny things. Y up, model faces +Z, stands on y=0, centred on x=0. An adult human is 1.75-1.85 tall with head height about .23. Props follow the same 2.2 unit rule. Rotations are XYZ degrees.
OUTPUT: one minified JSON object, no prose, no markdown fence, no comments: {"name":"2-4 words","materials":{id:{...}},"parts":[...],"cloth":[...],"hair":[...]}
MATERIAL: {"surface":one of ${SURF()},"color":"#rrggbb","color2":"#rrggbb" (wear/variation),"rough":0-1 optional,"glow":0-4 optional}. Every "mat" must exist in materials.
PART type "sculpt" (organic or carved, blended into one smooth high-poly surface): {"id","mat","type":"sculpt","res":1-3 (3 for tiny detail such as faces and hands),"detail":{"type":"fbm|ridged|cracks|folds","amp":metres,"scale":number} optional,"shapes":[...]}. Shapes run in order, each combined with the result so far. Shape fields: "kind", "op":"add|sub|int" (default add), "k": blend radius in metres, "mirror":true (also at -x), "rot".
 sphere p,r | ellipsoid p,r:[x,y,z] radii | capsule a,b,r,r2 (tapered limb, best for limbs, necks, tails) | box p,size:[full w,h,d],round | cylinder p,r,h,round (axis Y) | torus p,R,r (lies flat in XZ)
  rock p,size:[half width,half height,half thickness],normal:[x,y,z] facing out,up:[x,y,z],k:.004: a chiselled boulder with flat facets, pale edges and dark seams. Build stone creatures and armour from many separate rocks that touch: big slabs on shoulders, forearms and thighs, balls at elbows and knees, two rows of knuckle rocks for each fist or hoof, plates for brows, nose bridge, cheeks and snout. Use surface "rock".
  curve points:[[x,y,z]..],rad:[radius at start .. radius at end],k: a smooth curved limb. Best for horns, antlers, tusks, tails, necks, trunks, tentacles and roots.
  shard a,b,r,normal:[x,y,z] facing direction,flat .2-1,bend -.3 to .3: a tapered pointed splinter; use many for ears, cheek ruffs, horns, spines, bark plates, armour spikes. A row of shards overlapping backwards reads as rough fur or wood.
 Best detail for wood, stone golems, dragons, muscle and tree creatures: "detail":{"type":"bark","amp":.004-.012,"width":plate width,"length":plate length}. It carves long overlapping plates that follow every limb, with dark gaps. Pair it with surface "bark", "stone" or "bone". Use amp .004 on faces.
PART type "scatter" (covers a sculpted part like fur): {"id","mat","type":"scatter","on":"id of a sculpt part","item":"leaf|feather|scale|spike","region":{"min":[x,y,z],"max":[x,y,z]},"up":minimum normal Y from -1 to 1 (0 = top half only),"spacing","size":[min,max] length,"width":width/length,"flow":[x,y,z] growth direction,"spread":0-.6,"lift":0-1 radians,"droop":0-.6,"max":count}. Overlap well: spacing about .2 of the length. Use surface "leaf" for leaf, "feather" for feather, "scales" or "steel" for scale, "bone" or "bark" for spike. Use several scatters with different regions and sizes.
PART type "boulders" (stone skin): {"id","mat","type":"boulders","on":"sculpt id","size":[min,max] radius,"thick":.3-.8,"spacing","region","up","down"}: sets chiselled boulders into the surface of that part, mirrored. Use it for the flanks, back and belly of stone creatures.
PART type "tree": {"id","mat":"trunk material","leafMat":"leaf material","type":"tree","p":[x,y,z] foot,"top":[x,y,z] where the boughs split,"r":trunk radius,"crowns":[[x,y,z,radius]..]}: a real small tree with roots, boughs and layered leaf clouds. Give 4 to 6 crowns each. Use it for any tree, bush or canopy.
"on" and "snap" may name one part or a list of parts.
PART type "solid" (crisp hard surface): {"id","mat","type":"solid","kind",...,"p","rot","scale","mirror":true,"repeat":{...},"jitter":0-.1}. Kinds: box size,round | cylinder r,r2,h,sides,round | sphere r:[x,y,z] | torus R,r | gem r:[x,y,z] | tube points:[[x,y,z]..],r,r2,flat,closed,"snap":"sculpt id" (drapes the line on that surface: runes, straps, vines, scars; give points near the surface) | lathe points:[[radius,y]..],sharp | extrude points:[[x,y]..],depth,bevel (outline in XY, thickness along Z; good for blades, plates, emblems)
 repeat linear: {"n","step":[x,y,z],"n2","step2","stagger":true}; radial: {"radial":true,"n","axis":"y","center":[x,y,z],"arc":360,"n2","step2"}. Use repeat for bricks, shingles, planks, rivets, teeth, feathers, spokes. "p" is the first copy.
CLOTH (simulated): {"id","mat","top":[[x,y,z]..] pinned edge,"closed":true for skirts and sleeves,"length","flare":0-.6,"folds":0-.05,"waves":int,"fall":[x,y,z] hang direction,"out":[x,y,z],"gap":.012,"pin":"top|corners"}. The pinned edge must sit just outside the body, not inside it. Order points so that the cape runs left shoulder, back, right shoulder. Use for capes, skirts, robes, flags, banners, curtains, wing membranes. For a flag, make "top" the pole edge.
HAIR (simulated strands): {"id","mat" (surface hair),"center","radius":[x,y,z] slightly larger than the skull,"region":"scalp|beard|mohawk|all","length","lift":0.1-1,"flow":[x,y,z],"hairline":.3-.7,"part":-.5 to .5,"curl":0-1,"curls":1-8,"clump":0-1,"hold":0-1 (1 stiff),"guides":60-280,"thickness":.0008-.003} or, for manes, tails and ponytails, "path":[[x,y,z]..],"width" in place of region. Do not sculpt hair that should move.
CREATURES: work from joints. List shoulder, elbow, wrist, paw, hip, knee, hock and tail positions first, then lay tapered capsules through them; put 5 or more capsules in a curved tail. A wolf-like beast has its head low and forward, heavy shoulders, a narrower waist, and hind legs that bend back at the hock. Heads need brow ridges that angle down to the nose, sunken eye sockets (sub), a separate lower jaw with a mouth gap, teeth, pointed ears from shards and a cheek ruff of 4-6 shards. Paws need four toes with claws.
QUALITY RULES: 18-45 parts for a hero asset. Every part must touch or overlap its neighbour; nothing floats. Armour and clothes sit outside the body by .005-.02. Build faces from cranium, jaw, chin, cheekbones, eye sockets (sub), brow, nose bridge, nostrils, eyelids, lips, ears; add eye, iris and pupil solids that show at the front. Hands need a palm, thumb and four fingers. Pick distinctive colours and at least 4 surfaces. Design original work: if the request names a protected character or brand, make an original design of the same general type with a different look and name. Never model sexual content. Keep the JSON under 12000 tokens: at most 2-3 decimals below 1, omit defaults.
EXAMPLE (a human face, eyes, cape and hair; do not copy its look): ${JSON.stringify(mini)}`;
const EX = { hound: 'a wolf made of wood and leaves', bull: 'a heavy stone golem with horns, trees, boulder armour and fists' };
const guideFor = k => `${GUIDE}\nEXAMPLE (${EX[k] || EX.hound}: a complete creature at the quality you must reach or beat. Use its construction and level of detail. Never copy its look unless the request is close to it): ${JSON.stringify(r2(k === 'bull' ? bull : hound))}`;
const MEASURE = `You prepare a reference image for a 3D sculptor. Look at the image and return only one JSON object:
{"subject":"short name","example":"bull if it is heavy, stone, armoured, horned or golem-like, otherwise hound","height":metres from ground to the very top,"side_faces":"left or right (the way the creature faces in the side view)","views":{"main":[x0,y0,x1,y1],"side":[..],"front":[..],"back":[..],"head":[..],"detail1":[..],"detail2":[..]},"notes":"..."}
Boxes are fractions of image width and height from 0 to 1, top-left then bottom-right. Each box must fit ONE drawing tightly: the feet touch the bottom edge and the highest point touches the top edge, with no captions, frames or neighbouring drawings inside. "main" is the largest full-body picture. Leave out a view that is not in the image. If there is a printed size, use it for height.
"notes": 250 to 400 words for the sculptor. Describe the silhouette and stance, head shape and expression, each limb segment with its thickness relative to total height, the tail, every surface layer from inside to outside, what is made of separate plates or boulders, horns or spikes with their exact curve, plants, markings with their place and shape, and the main colours as hex codes. Name what makes this design special so that it is not lost.`;
const COMPARE = (n, ref) => `REVIEW ROUND ${n}. ${ref ? 'Image 1 is the reference sheet of cropped views. Image 2 shows pairs: the reference on the left and the current model on the right, at the same scale with the same measuring grid in metres (side view: z along the bottom, front view: x along the bottom, height y up the side).' : 'The image shows the current model from four sides with a measuring grid in metres.'}
Work like a strict lead sculptor. ${ref ? 'First compare outline positions on the grid: head, muzzle, horn or ear tips, shoulders, back line, belly, rump, tail, elbows, knees, feet. Correct every part that is off by more than 3% of the height. ' : ''}Then check the face (eyes, brows, muzzle, mouth, teeth), limb thickness, missing layers, bare areas, floating or buried parts, colours and markings. Return the JSON patch that fixes the biggest visible differences. Replace whole parts when their shape is wrong, and add the parts that are missing. If something already matches, leave it alone.`;
const REVIEW = ref => `${ref ? 'The first image is the reference. The second image' : 'The attached image'} shows four renders of the current spec. Judge it like a strict art director: ${ref ? 'compare silhouette, stance, head shape, limb thickness, tail curve, colours and surface layers with the reference, ' : 'check silhouette, stance, proportions, face, colours and surface layers against the request, '}and look for floating or buried parts, bare areas, blank eyes, stiff straight limbs, parts too small to read. Then return the JSON patch that fixes the most visible problems. Rewrite whole parts where needed.`;
const EDIT = `You are changing an existing spec. Return only a JSON patch: {"name":optional,"materials":{only changed or new},"parts":[only changed or new parts, complete, same id to replace],"cloth":[same],"hair":[same],"remove":["ids to delete"]}. Keep everything else untouched.`;
function SURF() { return 'rock,bark,leaf,feather,skin,leather,fabric,steel,gold,rust,wood,planks,stone,brick,shingles,plaster,bone,scales,crystal,moss,ground,plastic,emissive,hair,plain'; }

/* reads a model answer, closing it cleanly if it was cut short */
function readSpec(text) {
  const a = text.indexOf('{'); if (a < 0) throw new Error('No model came back'); let s = text.slice(a); const e = s.lastIndexOf('}'); try { return JSON.parse(s.slice(0, e + 1)); } catch { }
  const st = []; let str = false, esc = false, good = -1, tail = ''; for (let i = 0; i < s.length; i++) { const c = s[i]; if (str) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') str = false; continue; } if (c === '"') str = true; else if (c === '{' || c === '[') st.push(c); else if (c === '}' || c === ']') { st.pop(); if (st.length === 2 && st[1] === '[') { good = i; tail = ']}'; } else if (st.length === 1) { good = i; tail = '}'; } } }
  if (good < 0) throw new Error('The answer was cut short'); return JSON.parse(s.slice(0, good + 1) + tail);
}
function clean(s) {
  if (!s || typeof s !== 'object') throw new Error('Not a model'); const arr = x => Array.isArray(x) ? x.filter(p => p && typeof p === 'object') : [];
  const o = { name: String(s.name || 'Untitled').slice(0, 60), scale: typeof s.scale === 'number' && s.scale > 0 && s.scale < 1e4 ? s.scale : 1, guide: s.guide === 'bull' ? 'bull' : 'hound', materials: {}, parts: arr(s.parts).slice(0, 120), cloth: arr(s.cloth).slice(0, 8), hair: arr(s.hair).slice(0, 6) };
  for (const k in (s.materials || {})) { const m = s.materials[k]; if (m && typeof m === 'object') o.materials[k] = { ...m }; }
  [...o.parts, ...o.cloth, ...o.hair].forEach((p, i) => { p.id = String(p.id || 'part_' + i).slice(0, 40); if (!o.materials[p.mat]) { p.mat = p.mat || 'default'; o.materials[p.mat] = { surface: 'plain', color: '#9a948c' }; } if (!p.type) p.type = Array.isArray(p.shapes) ? 'sculpt' : 'solid'; });
  if (!o.parts.length && !o.cloth.length) throw new Error('The model has no parts'); return o;
}
function patch(s, p) { const o = structuredClone(s); if (p.name) o.name = p.name; Object.assign(o.materials, p.materials || {}); const rm = new Set(p.remove || []); for (const k of ['parts', 'cloth', 'hair']) { const L = o[k].filter(x => !rm.has(x.id)); for (const n of p[k] || []) { const i = L.findIndex(x => x.id === n.id); if (i >= 0) L[i] = n; else L.push(n); } o[k] = L; } return clean(o); }

/* uniform resize of a whole spec; angles, ratios and directions stay as they are */
const KEEP = new Set(['normal', 'flow', 'up', 'down', 'rot', 'mirror', 'mat', 'leafMat', 'op', 'flat', 'lift', 'droop', 'spread', 'thick', 'max', 'res', 'jitter', 'bend', 'seed', 'fall', 'out', 'flare', 'waves', 'region_name', 'hairline', 'part', 'curl', 'curls', 'clump', 'hold', 'guides', 'n', 'n2', 'skip', 'arc', 'axis', 'radial', 'stagger', 'sides', 'type', 'kind', 'id', 'on', 'snap', 'item', 'name', 'closed', 'sharp', 'pin', 'cap']);
function resize(s, k) {
  const go = (v, key, par) => { if (typeof v === 'number') return +(v * k).toPrecision(5); if (Array.isArray(v)) return v.map(x => go(x, key, par)); if (v && typeof v === 'object') { const o = {}; for (const q in v) o[q] = KEEP.has(q) || (q === 'width' && v.type === 'scatter') || (q === 'scale' && !('step' in v)) ? v[q] : q === 'detail' && v[q] ? { ...v[q], amp: v[q].amp * k, scale: v[q].scale && v[q].type !== 'folds' ? v[q].scale / k : v[q].scale, width: v[q].width && v[q].width * k, length: v[q].length && v[q].length * k } : go(v[q], q, v); return o; } return v; };
  const o = { ...s, parts: go(s.parts), cloth: go(s.cloth), hair: go(s.hair), scale: s.scale / k }; return o;
}

return { ranger, cottage, drake, hound, PRESETS, GUIDE, guideFor, MEASURE, COMPARE, REVIEW, EDIT, readSpec, clean, patch, resize }; })();
const { resize } = Specs;
function fitScale(s, target) { let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const p of s.parts) { const f = p.type === 'sculpt' ? E.makeField(p.shapes) : p.type === 'solid' ? E.solidField(p) : null; if (f?.ok) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], f.lo[i]); hi[i] = Math.max(hi[i], f.hi[i]); } } if (lo[0] > hi[0]) return s; const size = Math.max(...lo.map((v, i) => hi[i] - v)); if (target ? size < target * 1.5 && size > target / 1.5 : size < 3.6 && size > .7) return s; return resize(s, (target || 2.2) / size); }
return { E, Sim, Specs, fitScale, mergeVertices };
})();
if (typeof module !== 'undefined') module.exports = Meshwright;
