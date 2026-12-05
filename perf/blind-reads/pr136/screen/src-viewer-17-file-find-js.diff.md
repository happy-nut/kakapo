# src/viewer/17-file-find.js

404 lines — +1 −0.
`+` is added, `-` is the line the base revision had there, a blank mark is unchanged.

```
        ⋯ 87 unchanged lines folded ⋯
     88 │   } catch (e) { return null; }
     89 │ }
     90 │ 
     91 │ function sourceFindRow(lineIndex) {
     92 │   var body = document.getElementById('source-body');
     93 │   if (!body) return null;
+    94 │   flushSourceRows(); // a match can be anywhere in the file, not only in the painted window
     95 │   var exact = body.querySelector('.source-row[data-line-index="' + lineIndex + '"]');
     96 │   if (exact) return exact;
     97 │   return Array.prototype.find.call(body.querySelectorAll('.source-row[data-line-index]'), function (row) {
     98 │     var start = Number(row.dataset.lineIndex) || 0;
     99 │     var end = row.dataset.lineEnd == null ? start : Number(row.dataset.lineEnd);
    100 │     return lineIndex >= start && lineIndex <= end;
        ⋯ 304 unchanged lines folded ⋯
```
