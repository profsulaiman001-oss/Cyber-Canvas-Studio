import { Capacitor } from '@capacitor/core';

/** Saves an exported image: Gallery on Android (Capacitor), a download elsewhere. */
export async function saveExportedImage(dataUrl: string, filename: string): Promise<'gallery' | 'download'> {
  if (Capacitor.isNativePlatform()) {
    const [{ Media }, { Filesystem }] = await Promise.all([
      import('@capacitor-community/media'),
      import('@capacitor/filesystem'),
    ]);
    await Filesystem.requestPermissions();

    const albumName = 'Spiexel';
    let albums = (await Media.getAlbums()).albums;
    let album = albums.find((candidate) => candidate.name === albumName);
    if (!album) {
      try {
        await Media.createAlbum({ name: albumName });
      } catch {
        // Concurrent creation; resolved from the refreshed list below.
      }
      albums = (await Media.getAlbums()).albums;
      album = albums.find((candidate) => candidate.name === albumName);
    }
    if (!album?.identifier) throw new Error('The Spiexel album could not be created');

    await Media.savePhoto({
      path: dataUrl,
      albumIdentifier: album.identifier,
      fileName: filename.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_'),
    });
    return 'gallery';
  }

  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return 'download';
}
