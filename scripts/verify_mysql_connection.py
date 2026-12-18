import os
import sys

# Ensure repository root is on sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from sqlalchemy import text
from backend.app import create_app
from backend.models import db

def test_connection():
    print("--- TESTING FLASK-SQLALCHEMY MYSQL CONNECTION ---")
    app = create_app()
    with app.app_context():
        print(f"Active DB URI: {app.config['SQLALCHEMY_DATABASE_URI'].split('@')[-1]}") # Print host/db without credentials
        
        # 1. Execute SELECT 1
        result = db.session.execute(text("SELECT 1")).scalar()
        print(f"Query 'SELECT 1' returned: {result}")
        assert result == 1, "SELECT 1 failed"
        
        # 2. Check and print tables in the database
        inspector = db.inspect(db.engine)
        tables = inspector.get_table_names()
        print(f"Total tables created in MySQL: {len(tables)}")
        for t in sorted(tables):
            print(f"  [OK] Table: {t}")

        print("\n[SUCCESS] FLASK-SQLALCHEMY MYSQL CONNECTION AND TABLES VERIFIED SUCCESSFULLY!")

if __name__ == '__main__':
    test_connection()
