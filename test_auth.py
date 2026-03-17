from spotipy.oauth2 import SpotifyOAuth
import os
from dotenv import load_dotenv

load_dotenv()

sp_oauth = SpotifyOAuth(
    client_id=os.getenv('SPOTIPY_CLIENT_ID'),
    client_secret=os.getenv('SPOTIPY_CLIENT_SECRET'),
    redirect_uri='http://127.0.0.1:8888/callback',
    scope='user-read-currently-playing'
)

auth_url = sp_oauth.get_authorize_url()
print(f"Visit this URL: {auth_url}")