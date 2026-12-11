"""Saving that cannot fail silently."""
import unreal


def save(asset):
    """Save or raise. EditorAssetLibrary only returns False when, for example, the file is read-only."""
    if not unreal.EditorAssetLibrary.save_loaded_asset(asset, only_if_is_dirty=False):
        raise RuntimeError("could not save %s (read-only file? run: chmod -R u+w Content)" % asset.get_path_name())
