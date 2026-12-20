# Flask
kind=page trashed=False parent=Python Notes
props={}


## What is Flask
Flask is a small, lightweight Python web framework. You write routes as functions with decorators.
Install: pip install flask

## Basic app (app.py)
from flask import Flask, request, jsonify

app = Flask(__name__)

@app.route("/")
def home():
    return "Hello, Flask!"

@app.route("/hello/<name>")
def hello(name):
    return f"Hello, {name}!"

@app.route("/add", methods=["POST"])
def add():
    data = request.get_json()
    return jsonify({"sum": data["a"] + data["b"]})

if __name__ == "__main__":
    app.run(debug=True)
Run with python app.py, then open http://127.0.0.1:5000

## Key ideas
| Item | Purpose |
| @app.route(path) | Map a URL to a function |
| methods=[...] | Allowed HTTP methods (GET by default) |
| <name> in URL | Dynamic URL part |
| request | Incoming request data (form, JSON, args) |
| jsonify() | Return JSON responses |
| render_template() | Render HTML from the templates/ folder |
