// Test-only desktop. Like a hidden Electron window it has no MainWindowHandle.
using System;
using System.Runtime.InteropServices;
[assembly: System.Reflection.AssemblyProduct("RetainNote")]
class HiddenEditor {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct WindowClass {
        public uint style;
        public IntPtr proc;
        public int extra, bytes;
        public IntPtr instance, icon, cursor, background, menu;
        public string name;
    }
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern ushort RegisterClass(ref WindowClass info);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr CreateWindowEx(int ex, string cls, string title,
        int style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);
    [DllImport("kernel32.dll")] static extern IntPtr GetProcAddress(IntPtr module, string name);
    [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string name);
    static void Main() {
        var info = new WindowClass {
            instance = GetModuleHandle(null), name = "Chrome_WidgetWin_1",
            proc = GetProcAddress(GetModuleHandle("user32.dll"), "DefWindowProcW")
        };
        if (RegisterClass(ref info) == 0 || CreateWindowEx(0, info.name, "", 0, 0, 0, 20, 20,
            IntPtr.Zero, IntPtr.Zero, info.instance, IntPtr.Zero) == IntPtr.Zero) throw new Exception("No window");
        Console.WriteLine("ready");
        Console.ReadLine();
    }
}
