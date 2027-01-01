#!/usr/bin/env python3
"""Build Kit_Test, a small project that hosts the table kit, for rows_once.js. No database and no sign-in.

    python3 kit/table/test/make_project.py <out folder> [<kit folder>]     the kit folder defaults to this one

The views and the library are the kit's own, with two changes. The data binding calls Fixture.getRows, which runs kittable.getRows and
then holds each result back SPACING seconds, one at a time. Runs of the binding a few ms apart are otherwise sent as one websocket frame
or as two by chance (7 of 120 reloads, 30/12/2026); spaced out, every run that sends the rows is a frame of its own. And a param's change
calls Fixture.takeParams, which holds the args ['Held'] back HOLD seconds before kittable.takeParams, so a count that runs ahead of the
rows is there to be seen.
"""
import json
import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SPACING = 0.4
HOLD = 5
PROJECT = {"title": "Kit test", "description": "Table kit test project", "enabled": True, "inheritable": False}
PERSPECTIVE = "com.inductiveautomation.perspective"

FIXTURE = '''"""Fixture - the host's side of the Kit_Test project."""
import threading
import time

_lock = threading.Lock()


def listRows(prefix, *rest):
	"""Return one page of 200 rows; the prefix shows which args they were read with."""
	offset, limit = rest[-2:]
	return [{"name": u"%s %d" % (prefix, i), "state": u"ok"} for i in range(200)][offset:offset + limit]


def countRows(prefix, since=None):
	"""Return how many rows there are: 300 for the args ['Held'], and for the args ['Dated', since] only when since is a Date."""
	if prefix == "Dated" and not hasattr(since, "getTime"):
		raise ValueError("since is not a Date: %r" % since)
	return 300 if prefix == "Held" else 200


def getRows(value):
	"""Return the kit's own answer, each non-empty one held back so that it is sent on its own."""
	rows = kittable.getRows(value)
	if rows:
		with _lock:
			time.sleep(SPACING)
	return rows


def takeParams(view):
	"""Take the host's params as the kit does, the args ['Held'] only after a while."""
	args = view.params.args
	if not isinstance(args, (int, long)) and list(args)[:1] == ["Held"]:
		time.sleep(HOLD)
	kittable.takeParams(view)
'''.replace("SPACING", str(SPACING)).replace("HOLD", str(HOLD))

COLUMNS = [{"field": "name", "title": "Name", "type": "text", "width": 200}, {"field": "state", "title": "State", "type": "text", "width": 0}]
CHIPS = [COLUMNS[0], dict(COLUMNS[1], type="chip", tones={"ok": "ok"})]
# each button changes one thing the host hands the table
BUTTONS = [("tick", "self.view.custom.tick += 1"), ("args", "self.view.custom.args = ['Second']"),
           ("columns", "self.view.custom.columns = %r" % CHIPS), ("size", "self.view.custom.size = 50"),
           ("date", "self.view.custom.args = ['Dated', system.date.getDate(2027, 0, 1)]"),
           ("nested", "self.view.custom.args = ['Nested', ['a', {'b': 1}]]"),
           ("held", "self.view.custom.args = ['Held']"), ("bad", "self.view.custom.args = 5")]


def host(args):
    """The page: a button per change, and the table, opened with the args given."""
    buttons = [{"type": "ia.input.button", "meta": {"name": n}, "position": {"basis": "90px"}, "props": {"text": n, "style": {"classes": "t-" + n}},
                "events": {"component": {"onActionPerformed": {"type": "script", "scope": "G", "config": {"script": "\t" + code}}}}} for n, code in BUTTONS]
    bind = {"props.params." + p: {"binding": {"type": "property", "config": {"path": "view.custom." + c}}}
            for p, c in (("tick", "tick"), ("args", "args"), ("columns", "columns"), ("pageSize", "size"))}
    table = {"type": "ia.display.view", "meta": {"name": "Table"}, "position": {"grow": 1}, "propConfig": bind,
             "props": {"path": "Kit/Table", "params": {"title": "Kit test", "key": "test", "source": "Fixture.listRows", "countSource": "Fixture.countRows",
                                                       "args": args, "columns": COLUMNS, "tick": 0, "pageSize": 100}}}
    return {"custom": {"tick": 0, "args": args, "columns": COLUMNS, "size": 100}, "params": {}, "props": {"defaultSize": {"width": 1000, "height": 600}},
            "root": {"type": "ia.container.flex", "meta": {"name": "root"}, "props": {"direction": "column"}, "children": [
                {"type": "ia.container.flex", "meta": {"name": "Buttons"}, "position": {"basis": "40px", "shrink": 0}, "children": buttons}, table]}}


def put(folder, name, content, scope="G", attrs=None):
    """Write one resource: its file and its resource.json."""
    os.makedirs(folder, exist_ok=True)
    with open(os.path.join(folder, name), "w") as f:
        f.write(content if isinstance(content, str) else json.dumps(content, indent=2))
    with open(os.path.join(folder, "resource.json"), "w") as f:
        json.dump({"scope": scope, "version": 1, "restricted": False, "overridable": True, "files": [name], "attributes": attrs or {}}, f, indent=2)


def is_ours(out):
    """Whether the folder holds a project this script wrote, by its project.json."""
    try:
        with open(os.path.join(out, "project.json")) as f:
            found = json.load(f)
    except (OSError, ValueError):
        return False
    return isinstance(found, dict) and all(found.get(k) == PROJECT[k] for k in ("title", "description"))


def main(out, kit):
    """Write the project folder."""
    # the folder is emptied first, so one that holds anything else is left alone
    if os.path.lexists(out) and not (os.path.isdir(out) and not os.listdir(out)) and not is_ours(out):
        sys.exit("%s is not a Kit_Test project: nothing written" % out)
    sys.path.insert(0, kit)
    import kit_table
    shutil.rmtree(out, ignore_errors=True)
    persp = os.path.join(out, PERSPECTIVE)
    os.makedirs(persp)
    with open(os.path.join(out, "project.json"), "w") as f:
        json.dump(PROJECT, f)
    kit_table.main(out)
    for name in ("Table", "TableMenu", "TableMenuItem"):
        folder = os.path.join(persp, "views", "Kit", name)
        with open(os.path.join(folder, "view.json")) as f:
            text = f.read()
        if name == "Table":
            if text.count("return kittable.getRows(value)") != 1:
                sys.exit("the data binding no longer calls kittable.getRows(value): update make_project.py")
            text = text.replace("return kittable.getRows(value)", "return Fixture.getRows(value)")
            if text.count("kittable.takeParams(self.view)") != 3:
                sys.exit("args, columns and pageSize no longer each call kittable.takeParams(self.view): update make_project.py")
            text = text.replace("kittable.takeParams(self.view)", "Fixture.takeParams(self.view)")
        put(folder, "view.json", text)
    put(os.path.join(persp, "views", "Host"), "view.json", host(["First"]))
    put(os.path.join(persp, "views", "BadHost"), "view.json", host(5))
    put(os.path.join(persp, "page-config"), "config.json", {"pages": {"/": {"title": "Kit test", "viewPath": "Host"}, "/bad": {"title": "Kit test, bad args", "viewPath": "BadHost"}}})
    put(os.path.join(persp, "session-props"), "props.json", {"custom": {"kitTables": {}}, "props": {}})
    scripts = os.path.join(out, "ignition", "script-python")
    with open(os.path.join(kit, "kittable", "code.py")) as f:
        put(os.path.join(scripts, "kittable"), "code.py", f.read(), "A", {"hintScope": 2})
    put(os.path.join(scripts, "Fixture"), "code.py", FIXTURE, "A", {"hintScope": 2})


if __name__ == "__main__":
    if len(sys.argv) not in (2, 3):
        sys.exit("usage: python3 kit/table/test/make_project.py <out folder> [<kit folder>]")
    main(sys.argv[1], os.path.abspath(sys.argv[2] if len(sys.argv) == 3 else os.path.dirname(HERE)))
