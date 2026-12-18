"""
CarePluse - Admin User Creation & Password Management Utility
Run this script to create a new administrator account or update an existing admin's password in the database.
"""

import uuid
from backend.app import create_app
from backend.models import db, User, utcnow
from backend.services.password_service import hash_password, check_password

# ==============================================================================
# CONFIGURATION: Change these values before running the script
# ==============================================================================
ADMIN_EMAIL = ""          # Admin login email address
ADMIN_PASSWORD = ""       # Plain text password to hash and store
ADMIN_NAME = ""         # Full name displayed in Admin Dashboard
ADMIN_PHONE = "+91"              # 10-digit mobile contact number
# ==============================================================================


def setup_admin():
    print("=" * 65)
    print("       CAREPLUSE - ADMIN CREDENTIALS CONFIGURATION")
    print("=" * 65)

    clean_email = ADMIN_EMAIL.strip().lower()
    plain_password = ADMIN_PASSWORD.strip()
    name = ADMIN_NAME.strip()
    phone = ADMIN_PHONE.strip()

    if not clean_email or not plain_password:
        print("[ERROR] ADMIN_EMAIL and ADMIN_PASSWORD cannot be empty.")
        return False

    app = create_app()

    with app.app_context():
        # Search for existing admin account matching both email and role='admin'
        admin = User.query.filter(
            (User.email == clean_email) & (User.role == 'admin')
        ).first()

        pass_hash = hash_password(plain_password)

        if admin:
            print(f"\n[INFO] Found existing Administrator account (ID: {admin.id})")
            print(f"       Updating password and verifying account...")
            admin.password_hash = pass_hash
            admin.name = name
            admin.phone = phone
            admin.is_verified = True
            admin.updated_at = utcnow()
            action = "UPDATED"
        else:
            print(f"\n[INFO] No existing admin found with email '{clean_email}'.")
            print(f"       Creating brand new Administrator account...")
            admin_id = f"admin-{uuid.uuid4().hex[:8]}"
            admin = User(
                id=admin_id,
                name=name,
                email=clean_email,
                phone=phone,
                password_hash=pass_hash,
                role='admin',
                is_verified=True,
                created_at=utcnow(),
                updated_at=utcnow()
            )
            db.session.add(admin)
            action = "CREATED"

        try:
            db.session.commit()
            print(f"[SUCCESS] Administrator account successfully {action} in the database!")
        except Exception as e:
            db.session.rollback()
            print(f"[ERROR] Database commit failed: {e}")
            return False

        # Verification check
        verification_passed = check_password(plain_password, admin.password_hash)

        print("\n" + "-" * 65)
        print("                 ADMIN ACCOUNT DETAILS")
        print("-" * 65)
        print(f"  User ID           : {admin.id}")
        print(f"  Name              : {admin.name}")
        print(f"  Email (Login)     : {admin.email}")
        print(f"  Role              : {admin.role}")
        print(f"  Verified Status   : {admin.is_verified}")
        print(f"  Password Hashed   : {'[SECURELY HASHED]' if verification_passed else '[FAIL]'}")
        print("-" * 65)
        print("\n[NEXT STEP] You can now sign in at the Admin Portal (/admin) using:")
        print(f"  - Email    : {clean_email}")
        print(f"  - Password : {plain_password}")
        print("=" * 65)

    return True


if __name__ == '__main__':
    setup_admin()
