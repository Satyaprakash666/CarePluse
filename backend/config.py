import os
import urllib.parse
from pathlib import Path
from datetime import timedelta
from dotenv import load_dotenv

# Always load project root .env file regardless of working directory
_ENV_PATH = Path(__file__).resolve().parent.parent / '.env'
load_dotenv(dotenv_path=_ENV_PATH)

class Config:
    SECRET_KEY = os.environ.get('SECRET_KEY', 'carepluse-insecure-dev-key-change-in-prod')
    JWT_SECRET_KEY = os.environ.get('JWT_SECRET_KEY', 'carepluse-jwt-secret-key-change-in-prod')
    JWT_ACCESS_TOKEN_EXPIRES = timedelta(hours=12)

    # Primary relational database: MySQL per requirements.
    # Reads environment variables and encodes credentials safely.
    MYSQL_HOST = os.environ.get('MYSQL_HOST', '127.0.0.1')
    MYSQL_PORT = os.environ.get('MYSQL_PORT', '3306')
    MYSQL_USER = os.environ.get('MYSQL_USER', 'project')
    MYSQL_PASSWORD = os.environ.get('MYSQL_PASSWORD', '')
    MYSQL_DB = os.environ.get('MYSQL_DATABASE', os.environ.get('MYSQL_DB', 'carepluse_db'))

    # Safely URL-encode credentials for special characters (e.g. '@', ':', '/')
    _encoded_user = urllib.parse.quote_plus(MYSQL_USER) if MYSQL_USER else ''
    _encoded_password = urllib.parse.quote_plus(MYSQL_PASSWORD) if MYSQL_PASSWORD else ''

    # Fallback to sqlite for testing/offline environments if USE_MYSQL is not 'true'
    _mysql_uri = f'mysql+pymysql://{_encoded_user}:{_encoded_password}@{MYSQL_HOST}:{MYSQL_PORT}/{MYSQL_DB}?charset=utf8mb4'
    SQLALCHEMY_DATABASE_URI = os.environ.get(
        'DATABASE_URL',
        _mysql_uri if os.environ.get('USE_MYSQL', 'true').lower() in ('true', '1') else 'sqlite:///carepluse.db'
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False

    # Connection pooling and health checks (Requirement Phase 2)
    SQLALCHEMY_ENGINE_OPTIONS = {
        "pool_pre_ping": True,     # Health-check connections before checkout
        "pool_recycle": 280,       # Recycle connections before MySQL 300s timeout
        "pool_size": 10,
        "max_overflow": 20,
        "pool_timeout": 30,
    }

    # Centralized OTP settings (Phase 4: 5-minute configurable expiry)
    OTP_EXPIRY_MINUTES = int(os.environ.get('OTP_EXPIRY_MINUTES', 5))
    OTP_MAX_ATTEMPTS = int(os.environ.get('OTP_MAX_ATTEMPTS', 5))
    DOCTOR_ACCESS_DURATION_MINUTES = int(os.environ.get('DOCTOR_ACCESS_DURATION_MINUTES', 30))

    # ── Gmail API (Single Centralized OTP Delivery via GMAIL_TOKEN_JSON) ──────
    GMAIL_TOKEN_JSON = os.environ.get('GMAIL_TOKEN_JSON', '')

    # ── AI Model Configuration (Change model in ONE PLACE here) ───────────────
    # Supports Groq (e.g. 'qwen/qwen3.8-27b'), Gemini ('gemini-1.5-flash'), OpenAI ('gpt-4o-mini')
    CAREPLUSE_AI_MODEL = os.environ.get('CAREPLUSE_AI_MODEL', 'qwen/qwen3.8-27b')
    GROQ_API_KEY = os.environ.get('GROQ_API_KEY', '')
    GEMINI_API_KEY = os.environ.get('GEMINI_API_KEY', os.environ.get('GOOGLE_API_KEY', ''))
    OPENAI_API_KEY = os.environ.get('OPENAI_API_KEY', '')
    AI_RETENTION_CHAT_LIMIT = 5

    # ── MongoDB Settings (for Medical File / Photo / Document Uploads) ────────
    MONGO_URI = os.environ.get(
        'MONGO_URI',
        'mongodb+srv://satyasp3466_db_user:satya%40123@cluster0.ui5hajh.mongodb.net/carepluse_files?retryWrites=true&w=majority'
    )
    MONGO_DB_NAME = os.environ.get('MONGO_DB_NAME', 'carepluse_files')
