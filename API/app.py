import logging

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from dotenv import load_dotenv

if __package__:
    from .routes import register_routes
else:
    import sys
    from pathlib import Path
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    from API.routes import register_routes

load_dotenv()

app = FastAPI(title="BolFitness API")
@app.middleware("http")
async def jwt_auth_middleware(request: Request, call_next):
    auth_header = request.headers.get("Authorization")
    request.state.user = None
    if auth_header and auth_header.startswith("Bearer "):
        token = auth_header.split(" ", 1)[1].strip()
        try:
            if __package__:
                from .config.security import decode_access_token
            else:
                from API.config.security import decode_access_token
            request.state.user = decode_access_token(token)
        except Exception:
            request.state.user = None

    try:
        return await call_next(request)
    except Exception:
        logging.getLogger("bolfitness.api").exception("Unhandled API request error")
        return JSONResponse(
            status_code=500,
            content={"detail": "Error interno del servidor. Revisa el registro de la API."},
        )


# Keep CORS outside the request middleware so even handled 500 responses receive
# the CORS headers needed by the browser to show the API's error alert.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# register only routes; all logic and lifecycle hooks are handled in the routes package
register_routes(app)


@app.get("/health")
async def health():
    return {"status": "ok"}
