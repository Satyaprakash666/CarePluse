import os
from flask import Flask, jsonify
from flask_cors import CORS
from flask_jwt_extended import JWTManager
from backend.config import Config
from backend.models import db

jwt = JWTManager()

def create_app(config_class=Config):
    app = Flask(__name__)
    app.config.from_object(config_class)

    # Enable CORS for frontend integration
    CORS(app, resources={r"/api/*": {"origins": "*"}})

    # Enable ProxyFix to respect reverse proxies and forwarded client IPs
    from werkzeug.middleware.proxy_fix import ProxyFix
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1, x_prefix=1)

    # Initialize extensions
    db.init_app(app)
    jwt.init_app(app)

    # Register blueprints
    from backend.routes.auth_routes import auth_bp
    from backend.routes.case_routes import case_bp
    from backend.routes.history_routes import history_bp
    from backend.routes.ai_routes import ai_bp
    from backend.routes.admin_routes import admin_bp
    from backend.routes.affiliation_routes import affiliation_bp
    from backend.routes.attachment_routes import attachment_bp

    app.register_blueprint(auth_bp)
    app.register_blueprint(case_bp)
    app.register_blueprint(history_bp)
    app.register_blueprint(ai_bp)
    app.register_blueprint(admin_bp)
    app.register_blueprint(affiliation_bp)
    app.register_blueprint(attachment_bp)

    @app.route('/api/health', methods=['GET'])
    def health_check():
        db_status = "connected"
        try:
            from sqlalchemy import text
            db.session.execute(text("SELECT 1")).scalar()
        except Exception as e:
            db_status = f"unhealthy: {str(e)}"

        is_ok = "unhealthy" not in db_status
        return jsonify({
            "status": "healthy" if is_ok else "degraded",
            "service": "CarePluse API",
            "database": db_status,
            "database_engine": app.config.get('SQLALCHEMY_DATABASE_URI', '').split('://')[0],
            "version": "1.0.0"
        }), 200 if is_ok else 503

    # Auto create tables and ensure compound unique index for development/production
    with app.app_context():
        db.create_all()
        try:
            from sqlalchemy import text
            engine_name = app.config.get('SQLALCHEMY_DATABASE_URI', '')
            if 'mysql' in engine_name:
                idx_res = db.session.execute(text("SHOW INDEX FROM users;")).fetchall()
                idx_names = [r[2] for r in idx_res]
                for r in idx_res:
                    if r[2] == 'ix_users_email' and r[1] == 0:
                        db.session.execute(text("ALTER TABLE users DROP INDEX ix_users_email;"))
                        db.session.execute(text("ALTER TABLE users ADD INDEX ix_users_email (email);"))
                        break
                if 'uq_user_email_role' not in idx_names:
                    db.session.execute(text("ALTER TABLE users ADD UNIQUE INDEX uq_user_email_role (email, role);"))
                # Ensure patient_profiles has vitals column
                from sqlalchemy import inspect
                inspector = inspect(db.engine)
                pp_cols = [c['name'] for c in inspector.get_columns('patient_profiles')]
                if 'vitals' not in pp_cols:
                    db.session.execute(text("ALTER TABLE patient_profiles ADD COLUMN vitals TEXT;"))
                if db.engine.dialect.name == 'mysql':
                    att_cols = {c['name']: c for c in inspector.get_columns('attachments')}
                    if 'entry_id' in att_cols and not att_cols['entry_id'].get('nullable', True):
                        db.session.execute(text("ALTER TABLE attachments MODIFY COLUMN entry_id VARCHAR(36) NULL;"))
                    ft_col = att_cols.get('file_type')
                    if ft_col and (getattr(ft_col.get('type'), 'length', 120) or 0) < 120:
                        db.session.execute(text("ALTER TABLE attachments MODIFY COLUMN file_type VARCHAR(120) NOT NULL;"))
                ai_cols = [c['name'] for c in inspector.get_columns('ai_messages')]
                if 'is_committed' not in ai_cols:
                    db.session.execute(text("ALTER TABLE ai_messages ADD COLUMN is_committed BOOLEAN NOT NULL DEFAULT FALSE;"))
                db.session.commit()
        except Exception:
            db.session.rollback()

    return app

if __name__ == '__main__':
    app = create_app()
    app.run(host='0.0.0.0', port=5000, debug=True)

