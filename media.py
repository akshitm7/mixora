"""Read and control whatever Windows says is playing, in any app. No streaming-service API."""
import asyncio
from datetime import datetime, timezone

from winrt.windows.media.control import GlobalSystemMediaTransportControlsSessionManager as Manager
from winrt.windows.storage.streams import DataReader

PLAYING = 4


VIDEO = 2  # MediaPlaybackType.Video
# Video apps often claim to be playing "music" (Netflix does), so name them.
VIDEO_APPS = ('netflix', 'primevideo', 'amazonvideo', 'disney', 'hotstar', 'jiocinema', 'zunevideo')


async def is_music(session):
    """Mixora is for music: not a video app, not marked as video, and it names an artist."""
    if any(word in session.source_app_user_model_id.lower() for word in VIDEO_APPS):
        return False
    kind = session.get_playback_info().playback_type
    if kind is not None and int(kind) == VIDEO:
        return False
    props = await session.try_get_media_properties_async()
    return bool(props.artist.strip())


async def _sessions():
    everything = (await Manager.request_async()).get_sessions()
    return [s for s in everything if await is_music(s)]


async def _find(app_id):
    """The session for `app_id`; otherwise whichever is playing, otherwise the first."""
    sessions = await _sessions()
    for s in sessions:
        if s.source_app_user_model_id == app_id:
            return s
    for s in sessions:
        if int(s.get_playback_info().playback_status) == PLAYING:
            return s
    return sessions[0] if sessions else None


def app_name(app_id):
    if 'Spotify' in app_id:
        return 'Spotify'
    name = app_id.split('!')[0].split('_')[0]
    return name.removesuffix('.exe').split('.')[-1] or app_id


async def _read(app_id):
    everyone = [s.source_app_user_model_id for s in await _sessions()]
    s = await _find(app_id)
    if s is None:
        return {'apps': [], 'track': None}
    props = await s.try_get_media_properties_async()
    line, info = s.get_timeline_properties(), s.get_playback_info()
    can = info.controls
    playing = int(info.playback_status) == PLAYING
    raw = line.position.total_seconds()
    age = (datetime.now(timezone.utc) - line.last_updated_time).total_seconds()
    length = line.end_time.total_seconds()
    # Windows only refreshes the position now and then, so work out where it is now.
    position = raw + age if playing and 0 <= age < 3600 else raw
    return {
        'apps': [{'id': a, 'name': app_name(a)} for a in everyone],
        'app': s.source_app_user_model_id,
        'track': {'title': props.title, 'artist': props.artist, 'album': props.album_title,
                  'artwork': props.thumbnail is not None},
        'playing': playing,
        'position': max(0, min(position, length or position)),
        'raw_position': raw,
        'updated': line.last_updated_time.timestamp(),
        'length': length,
        'shuffle': bool(info.is_shuffle_active),
        'repeat': int(info.auto_repeat_mode) if info.auto_repeat_mode is not None else 0,  # 0 off, 1 song, 2 all
        'can': {'toggle': can.is_play_enabled or can.is_pause_enabled, 'next': can.is_next_enabled,
                'previous': can.is_previous_enabled, 'seek': can.is_playback_position_enabled,
                'shuffle': can.is_shuffle_enabled, 'repeat': can.is_repeat_enabled},
    }


async def _artwork(app_id):
    s = await _find(app_id)
    if s is None:
        return None
    props = await s.try_get_media_properties_async()
    if props.thumbnail is None:
        return None
    stream = await props.thumbnail.open_read_async()
    size = stream.size
    reader = DataReader(stream.get_input_stream_at(0))
    await reader.load_async(size)
    data = bytearray(size)
    reader.read_bytes(data)
    return bytes(data), stream.content_type or 'image/png'


async def _command(app_id, action, seconds=None):
    s = await _find(app_id)
    if s is None:
        return False
    if action == 'seek':
        return await s.try_change_playback_position_async(int(seconds * 10_000_000))  # 100 ns ticks
    if action == 'shuffle':
        return await s.try_change_shuffle_active_async(bool(seconds))
    if action == 'repeat':
        from winrt.windows.media import MediaPlaybackAutoRepeatMode
        return await s.try_change_auto_repeat_mode_async(MediaPlaybackAutoRepeatMode(seconds))
    call = {'play': s.try_play_async, 'pause': s.try_pause_async, 'toggle': s.try_toggle_play_pause_async,
            'next': s.try_skip_next_async, 'previous': s.try_skip_previous_async}.get(action)
    return await call() if call else False


def read(app_id=None):
    return asyncio.run(_read(app_id))


def artwork(app_id=None):
    return asyncio.run(_artwork(app_id))


def command(action, app_id=None, seconds=None):
    return asyncio.run(_command(app_id, action, seconds))
