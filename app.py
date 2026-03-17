from flask import Flask, request, redirect, session, render_template, jsonify
import spotipy
from spotipy.oauth2 import SpotifyOAuth
import os
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

# Initialize Flask app
app = Flask(__name__)
app.secret_key = os.getenv('SECRET_KEY')

# Spotify configuration
REDIRECT_URI = os.getenv('REDIRECT_URI', 'http://127.0.0.1:8888/callback')
SCOPE = 'user-read-currently-playing user-modify-playback-state user-read-playback-state playlist-read-private'

@app.route('/clear-session')
def clear_session():
    session.clear()
    return redirect('/welcome')

def create_spotify_oauth():
    return SpotifyOAuth(
        client_id=os.getenv('SPOTIPY_CLIENT_ID'),
        client_secret=os.getenv('SPOTIPY_CLIENT_SECRET'),
        redirect_uri=REDIRECT_URI,
        scope=SCOPE
    )

@app.route('/welcome')
def welcome():
    return render_template('landing.html')

@app.route('/')
def index():
    sp_oauth = create_spotify_oauth()
    
    # Force redirect to welcome if they didn't come from the welcome page
    if not request.args.get('from_welcome') and not (request.referrer and 'welcome' in request.referrer):
        return redirect('/welcome')
        
    if not session.get('token_info'):
        auth_url = sp_oauth.get_authorize_url()
        return redirect(auth_url)
        
    return render_template('player.html')

@app.route('/callback')
def callback():
    sp_oauth = create_spotify_oauth()
    #session.clear()
    code = request.args.get('code')
    
    if not code:
        return redirect('/welcome?error=authorization_failed')
    
    try:
        token_info = sp_oauth.get_access_token(code, as_dict = True)
        session.clear()
        session['token_info'] = token_info
        return redirect('/')
    except Exception as e:
        print(f"Error getting access token: {e}")
        return redirect('/welcome?error=token_failed')

@app.route('/current-track')
def get_current_track():
    if not session.get('token_info'):
        return jsonify({'error': 'Not authenticated'})
    
    try:
        token_info = session['token_info']
        
        # Check if token needs refresh
        sp_oauth = create_spotify_oauth()
        if sp_oauth.is_token_expired(token_info):
            token_info = sp_oauth.refresh_access_token(token_info['refresh_token'])
            session['token_info'] = token_info
        
        sp = spotipy.Spotify(auth=token_info['access_token'])
        current_track = sp.current_playback()
        
        if current_track is None or current_track['item'] is None:
            return jsonify({'error': 'No track playing'})
        
        track_data = {
            'name': current_track['item']['name'],
            'artist': current_track['item']['artists'][0]['name'],
            'album': current_track['item']['album']['name'],
            'cover_art': current_track['item']['album']['images'][0]['url'] if current_track['item']['album']['images'] else None,
            'is_playing': current_track['is_playing'],
            'duration': current_track['item']['duration_ms'] / 1000,
            'current_time': current_track['progress_ms'] / 1000 if current_track['progress_ms'] else 0
        }
        return jsonify(track_data)
    
    except Exception as e:
        print(f"Error getting current track: {e}")
        return jsonify({'error': f'Failed to get current track: {str(e)}'})

@app.route('/control/<action>', methods=['POST'])
def control_playback(action):
    if not session.get('token_info'):
        return jsonify({'error': 'Not authenticated'})
    
    try:
        token_info = session['token_info']
        
        # Check if token needs refresh
        sp_oauth = create_spotify_oauth()
        if sp_oauth.is_token_expired(token_info):
            token_info = sp_oauth.refresh_access_token(token_info['refresh_token'])
            session['token_info'] = token_info
        
        sp = spotipy.Spotify(auth=token_info['access_token'])
        
        if action == 'play':
            sp.start_playback()
        elif action == 'pause':
            sp.pause_playback()
        elif action == 'next':
            sp.next_track()
        elif action == 'previous':
            sp.previous_track()
        else:
            return jsonify({'error': 'Invalid action'})
        
        return jsonify({'success': True})
    
    except Exception as e:
        print(f"Error controlling playback: {e}")
        return jsonify({'error': f'Playback control failed: {str(e)}'})

@app.route('/prev-song', methods=['POST'])
def prev_song():
    if not session.get('token_info'):
        return jsonify({'error': 'Not authenticated'})
    
    try:
        token_info = session['token_info']
        
        # Check if token needs refresh
        sp_oauth = create_spotify_oauth()
        if sp_oauth.is_token_expired(token_info):
            token_info = sp_oauth.refresh_access_token(token_info['refresh_token'])
            session['token_info'] = token_info
        
        sp = spotipy.Spotify(auth=token_info['access_token'])
        sp.previous_track()
        return jsonify({'success': True})
    
    except Exception as e:
        print(f"Error going to previous song: {e}")
        return jsonify({'error': f'Previous song failed: {str(e)}'})

@app.route('/next-song', methods=['POST'])
def next_song():
    if not session.get('token_info'):
        return jsonify({'error': 'Not authenticated'})
    
    try:
        token_info = session['token_info']
        
        # Check if token needs refresh
        sp_oauth = create_spotify_oauth()
        if sp_oauth.is_token_expired(token_info):
            token_info = sp_oauth.refresh_access_token(token_info['refresh_token'])
            session['token_info'] = token_info
        
        sp = spotipy.Spotify(auth=token_info['access_token'])
        sp.next_track()
        return jsonify({'success': True})
    
    except Exception as e:
        print(f"Error going to next song: {e}")
        return jsonify({'error': f'Next song failed: {str(e)}'})

@app.route('/seek', methods=['POST'])
def seek():
    if not session.get('token_info'):
        return jsonify({'error': 'Not authenticated'})
    
    try:
        data = request.get_json()
        if not data or 'time' not in data:
            return jsonify({'error': 'Invalid request data'})
        
        seek_time = int(data['time'] * 1000)  # Convert to milliseconds
        
        token_info = session['token_info']
        
        # Check if token needs refresh
        sp_oauth = create_spotify_oauth()
        if sp_oauth.is_token_expired(token_info):
            token_info = sp_oauth.refresh_access_token(token_info['refresh_token'])
            session['token_info'] = token_info
        
        sp = spotipy.Spotify(auth=token_info['access_token'])
        sp.seek_track(seek_time)
        
        return jsonify({'success': True})
    
    except Exception as e:
        print(f"Error seeking track: {e}")
        return jsonify({'error': f'Seek failed: {str(e)}'})

@app.route('/logout')
def logout():
    session.clear()
    return redirect('/welcome')

if __name__ == '__main__':
    app.run(port=8888, debug=True)