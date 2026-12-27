// Hands a place's landmark picture to the Android widgets, once per photo.
export async function sharePicture(droid, id, pic) {
  if (!droid?.picture) return;
  const name = pic ? pic.page : '';
  if (droid.pictureName(id) === name) return;
  let data = '';
  if (pic) { const b = new Uint8Array(await pic.blob.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); data = btoa(s); }
  droid.picture(id, name, data, !!pic?.tall);
}
