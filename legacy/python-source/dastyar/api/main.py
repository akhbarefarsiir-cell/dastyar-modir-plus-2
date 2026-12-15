from contextlib import asynccontextmanager

from fastapi import FastAPI

from dastyar.api import bot_api, payments_api, platform_api, worker_api, workspace_api
from dastyar.bootstrap import bootstrap
from dastyar.db.session import SessionLocal


@asynccontextmanager
async def lifespan(app: FastAPI):
    async with SessionLocal() as session:
        await bootstrap(session)
    yield


app = FastAPI(title="Dastyar Platform API", lifespan=lifespan)
app.include_router(platform_api.router)
app.include_router(workspace_api.router)
app.include_router(bot_api.router)
app.include_router(worker_api.router)
app.include_router(payments_api.router)


@app.get("/health")
async def root_health() -> dict:
    return {"status": "ok"}
