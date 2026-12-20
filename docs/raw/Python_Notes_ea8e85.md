# Python Notes
kind=page trashed=False parent=Nyka
props={}


## Built-in types: methods by category

### Strings (str)
| Method | What it does | Example |
| upper() / lower() | Change case | "hi".upper() → "HI" |
| strip() | Remove leading/trailing spaces | " a ".strip() → "a" |
| split(sep) | Split into a list | "a,b".split(",") → ["a","b"] |
| join(list) | Join a list with a separator | "-".join(["a","b"]) → "a-b" |
| replace(old, new) | Replace text | "cat".replace("c","b") → "bat" |
| find(sub) | Index of substring, -1 if missing | "hello".find("l") → 2 |
| startswith() / endswith() | Check the start or end | "app.py".endswith(".py") → True |
| count(sub) | Count occurrences | "banana".count("a") → 3 |
| title() / capitalize() | Capitalize words or first letter | "hello world".title() |
| format() / f-string | Insert values | f"Hi {name}" |

### Lists (list)
| Method | What it does | Example |
| append(x) | Add item at end | a.append(4) |
| extend(iter) | Add many items | a.extend([5,6]) |
| insert(i, x) | Insert at index | a.insert(0, 9) |
| remove(x) | Remove first match | a.remove(4) |
| pop(i=-1) | Remove and return item | a.pop() |
| index(x) | Index of first match | a.index(5) |
| count(x) | Count matches | a.count(1) |
| sort() | Sort in place | a.sort(reverse=True) |
| reverse() | Reverse in place | a.reverse() |
| clear() / copy() | Empty / shallow copy | b = a.copy() |

### Dictionaries (dict)
| Method | What it does | Example |
| get(key, default) | Safe read | d.get("age", 0) |
| keys() / values() / items() | Views of keys, values, pairs | for k, v in d.items() |
| update(other) | Merge another dict | d.update({"x": 1}) |
| pop(key, default) | Remove and return value | d.pop("x") |
| setdefault(key, val) | Get or set default | d.setdefault("n", []) |
| popitem() | Remove last pair | d.popitem() |
| clear() / copy() | Empty / copy | d.clear() |

### Sets (set)
| Method | What it does | Example |
| add(x) | Add item | s.add(3) |
| remove(x) | Remove, error if missing | s.remove(3) |
| discard(x) | Remove, no error if missing | s.discard(3) |
| pop() | Remove an arbitrary item | s.pop() |
| union(o) / ` | ` | All items from both |
| intersection(o) / & | Shared items | a & b |
| difference(o) / - | Items only in first | a - b |
| issubset(o) | Is every item in o? | a.issubset(b) |

### Tuples (tuple)
| Method | What it does | Example |
| count(x) | Count matches | t.count(1) |
| index(x) | Index of first match | t.index(2) |
Tuples are immutable, so they have no add/remove methods.

### Files (file objects)
| Method | What it does | Example |
| open(path, mode) | Open a file (r, w, a, rb) | f = open("a.txt", "r") |
| read() | Read everything | text = f.read() |
| readline() / readlines() | One line / list of lines | lines = f.readlines() |
| write(s) | Write text | f.write("hi") |
| seek(pos) / tell() | Move / show position | f.seek(0) |
| close() | Close the file | f.close() |
Use with open(...) as f: so the file closes automatically.

### Built-in functions
| Function | What it does | Example |
| len(x) | Length | len([1,2]) → 2 |
| range(a, b, step) | Sequence of numbers | list(range(3)) |
| enumerate(x) | Index and value pairs | for i, v in enumerate(a) |
| zip(a, b) | Pair items from two iterables | list(zip(a, b)) |
| map(f, x) / filter(f, x) | Transform / select items | list(map(str, a)) |
| sorted(x, key=) | New sorted list | sorted(a, key=len) |
| sum() / min() / max() | Aggregates | sum([1,2,3]) |
| isinstance(o, T) | Type check | isinstance(3, int) |
| input(prompt) | Read user text | name = input("Name: ") |

## Classes and objects
| Concept | Syntax | What it does |
| Class | class Dog: | Blueprint for objects |
| Constructor | def __init__(self, name): | Runs when an object is created |
| self | self.name = name | Refers to the current object |
| Instance attribute | self.age = 3 | Data unique to each object |
| Class attribute | species = "canine" (inside class) | Data shared by all objects |
| Instance method | def bark(self): | Function that acts on one object |
| Class method | @classmethod with cls | Works on the class itself, e.g. alternate constructors |
| Static method | @staticmethod | Plain function grouped in the class, no self or cls |
| Property | @property | Use a method like an attribute |
| Inheritance | class Puppy(Dog): | Child class reuses parent code |
| super() | super().__init__(name) | Calls the parent class method |
| __str__ | def __str__(self): | Text shown by print(obj) |
| __repr__ | def __repr__(self): | Developer text, shown in the console |
| __eq__ | def __eq__(self, other): | Defines == behaviour |
| __len__ | def __len__(self): | Defines len(obj) |
| isinstance() | isinstance(d, Dog) | Checks if an object is of a class |
| hasattr() / getattr() / setattr() | getattr(d, "name") | Work with attributes by name |
| Dataclass | @dataclass | Auto-creates __init__, __repr__, __eq__ |
class Dog:
    species = "canine"              # class attribute

    def __init__(self, name, age):
        self.name = name            # instance attributes
        self.age = age

    def bark(self):
        return f"{self.name} says woof"

    @property
    def is_old(self):
        return self.age > 10

    def __str__(self):
        return f"Dog({self.name}, {self.age})"


class Puppy(Dog):
    def __init__(self, name):
        super().__init__(name, 0)


d = Dog("Rex", 12)
print(d.bark(), d.is_old, d)

## Web frameworks
- Flask: see sub-page Flask
- FastAPI: see sub-page FastAPI

