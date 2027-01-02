# Table kit

A toolbar, column menu and group rows round Ignition's stock Perspective Table. No module: three views (`Kit/Table`, `Kit/TableMenu`, `Kit/TableMenuItem`), one script library module and a block of stylesheet. This folder is the single source; a project holds a copy.

| File | What it is | Copy it to |
| --- | --- | --- |
| `kit_table.py` | Generates the three views. Its docstring is the contract a host table fills in (source function, columns, key, tick, paging, row action). | `tools/kit_table.py` |
| `kittable/code.py` | The library module every binding and event of the views calls. | `ignition/script-python/kittable/code.py` |
| `kit_rules.css` | The stylesheet block, `BEGIN table kit` to `END table kit`. The block's top comment lists the `--kit-*` tokens the project defines. | `tools/kit_rules.css`, appended to the project stylesheet by the project's own build |

## Copy it in, or refresh a copy

From a checkout of this repo at the tag the project's gate runs (`v1`), with `$KIT` as that checkout's `kit/table` and `$P` as the project repo:

```
cp $KIT/kit_table.py $KIT/kit_rules.css $P/tools/
cp $KIT/kittable/code.py $P/ignition/script-python/kittable/code.py
python3 $P/tools/kit_table.py $P        # rewrites the three Kit/* views
```

Then put `kit_rules.css` into the project stylesheet in place of the existing block (the project's stylesheet build does this) and scan the project onto the gateway. Do not edit a copy; change it here, release it, and refresh each project.

## Test: rows, count and errors

`test/make_project.py` builds `Kit_Test`: the kit, five host pages and a small script library that supplies the rows. It empties the folder it is given first, so it refuses one that holds anything other than an earlier `Kit_Test`. Put the project on a throwaway gateway as `Kit_Test`, scan, then run `test/rows_once.js` (needs Playwright). It checks that:

- the rows cross the websocket exactly once when the page opens, when it reloads, and when the host changes `tick`, `args`, `columns` or `pageSize`, or `source`, `countSource` and `args` together. It does not change the other params, and the opening check has a fixed `source`: a bound one can arrive after the table has started, and the rows are then sent twice;
- a Date in `args` reaches `countSource` as a Date;
- the count does not change before the kit has taken the args the rows are read with;
- when one script changes `source`, `countSource` and `args`, neither source is called with the other's `args`. The kit waits 0.3 s for them, so a host binding slower than that is not covered;
- `args` or `columns` that cannot be read, and a source that raises a Java exception, show the error in the table, both at opening and later. Good ones after them bring the table back.

The test project holds each run of the data binding back 0.4 s, so that every run is a websocket frame of its own. It counts runs that send rows; it does not measure load time.

```
python3 $KIT/test/make_project.py <gateway>/data/projects/Kit_Test
node $KIT/test/rows_once.js http://<gateway>:8088
```

## Freshness check

Gate rule K1 runs on any repo with a `kittable` script package or a `Kit/Table` view. It fails when `kittable/code.py`, a `kit_table.py` or `kit_rules.css` copy, the stylesheet's table kit block, or any of the three views differs from this folder at the tag the gate is running from. The views are compared with what `kit_table.py` here generates, not with a stored copy.
