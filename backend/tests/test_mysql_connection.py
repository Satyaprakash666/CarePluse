import os
import pytest
from sqlalchemy import text
from backend.config import Config
from backend.app import create_app
from backend.models import db

def test_mysql_real_connection_and_table_schema():
    """
    Phase 2 & Phase 11:
    Verify Flask-SQLAlchemy establishes a real connection to the configured MySQL server,
    executes queries, and verifies the 14 application tables exist.
    """
    if os.environ.get('USE_MYSQL', 'true').lower() not in ('true', '1'):
        pytest.skip("USE_MYSQL is not set to true; skipping live MySQL test.")

    try:
        app = create_app()
        with app.app_context():
            # Test real query execution
            res = db.session.execute(text("SELECT 1")).scalar()
            assert res == 1

            # Inspect real tables in carepluse_db
            inspector = db.inspect(db.engine)
            tables = inspector.get_table_names()
            required_tables = [
                'users', 'patient_profiles', 'doctor_profiles', 'hospital_profiles',
                'cases', 'medical_history', 'attachments', 'edit_audits',
                'case_access_permissions', 'ai_conversations', 'ai_messages',
                'otp_verifications', 'application_reviews', 'audit_logs'
            ]
            for rt in required_tables:
                assert rt in tables, f"Missing table in MySQL: {rt}"
    except Exception as e:
        if "Can't connect to MySQL" in str(e) or "10013" in str(e):
            pytest.skip(f"MySQL server not reachable in sandboxed test run: {e}")
        else:
            raise e
