# FastAPI
kind=page trashed=False parent=Python Notes
props={}


## What is FastAPI
FastAPI is a modern, fast Python web framework for building APIs. It uses type hints for validation and creates interactive docs automatically.
Install: pip install fastapi uvicorn

## Basic app (main.py)
from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI()

class Item(BaseModel):
    name: str
    price: float
    in_stock: bool = True

items: dict[int, Item] = {}

@app.get("/")
def home():
    return {"message": "Hello, FastAPI!"}

@app.get("/items/{item_id}")
def read_item(item_id: int, q: str | None = None):
    return {"item_id": item_id, "q": q}

@app.post("/items/{item_id}")
def create_item(item_id: int, item: Item):
    items[item_id] = item
    return item
Run with uvicorn main:app --reload, then open http://127.0.0.1:8000/docs for the automatic Swagger UI.

## Key ideas
| Item | Purpose |
| @app.get / post / put / delete | Define HTTP endpoints |
| Path parameter {item_id} | Part of the URL, type-checked |
| Query parameter q | Optional ?q=... in the URL |
| BaseModel (Pydantic) | Validates request bodies |
| /docs | Auto-generated interactive docs |
| Status code | Use status_code=201 in the decorator |
