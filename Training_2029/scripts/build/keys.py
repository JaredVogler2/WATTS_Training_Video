"""A full-size keyboard: every cap with its legend, place and size in key units (1 unit = 19.05 mm)."""
def layout():
    out = []
    def row(y, x, keys):
        for k in keys:
            t, w = k if isinstance(k, tuple) else (k, 1); 
            if t is not None: out.append((t, x, y, w, 1))
            x += w
    row(0, 0, ['Esc', (None, 1), 'F1', 'F2', 'F3', 'F4', (None, .5), 'F5', 'F6', 'F7', 'F8', (None, .5), 'F9', 'F10', 'F11', 'F12', (None, .25), 'PrtSc', 'ScrLk', 'Pause'])
    row(1.4, 0, ['~\n`', '!\n1', '@\n2', '#\n3', '$\n4', '%\n5', '^\n6', '&\n7', '*\n8', '(\n9', ')\n0', '_\n-', '+\n=', ('Backspace', 2), (None, .25), 'Ins', 'Home', 'PgUp', (None, .25), 'Num', '/', '*', '-'])
    row(2.4, 0, [('Tab', 1.5), *'QWERTYUIOP', '{\n[', '}\n]', ('|\n\\', 1.5), (None, .25), 'Del', 'End', 'PgDn', (None, .25), '7', '8', '9'])
    row(3.4, 0, [('Caps Lock', 1.75), *'ASDFGHJKL', ':\n;', '"\n\'', ('Enter', 2.25), (None, 3.5), '4', '5', '6'])
    row(4.4, 0, [('Shift', 2.25), *'ZXCVBNM', '<\n,', '>\n.', '?\n/', ('Shift', 2.75), (None, 1.25), '\u2191', (None, 1.25), '1', '2', '3'])
    row(5.4, 0, [('Ctrl', 1.25), ('Win', 1.25), ('Alt', 1.25), ('', 6.25), ('Alt', 1.25), ('Win', 1.25), ('Menu', 1.25), ('Ctrl', 1.25), (None, .25), '\u2190', '\u2193', '\u2192', (None, .25), ('0', 2), '.'])
    out.append(('+', 21.5, 2.4, 1, 2)); out.append(('Enter', 21.5, 4.4, 1, 2))
    return out, 22.5, 6.4
