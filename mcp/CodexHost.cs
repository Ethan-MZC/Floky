// Chrome native messaging launches this executable, not a shell. Both runtime
// paths are fixed at installation. The Node adapter checks the Codex package.
using System;
using System.Diagnostics;
using System.IO;
using System.Text.RegularExpressions;
using System.Threading;

class CodexHost {
    static void Relay(Stream source, Stream target) {
        var buffer = new byte[8192];
        int size;
        while ((size = source.Read(buffer, 0, buffer.Length)) > 0) {
            target.Write(buffer, 0, size);
            target.Flush();
        }
    }
    static int Main(string[] args) {
        try {
            string dir = AppDomain.CurrentDomain.BaseDirectory;
            string name = Path.GetFileName(System.Reflection.Assembly.GetExecutingAssembly().Location);
            bool sdk = String.Equals(name, "FlokySdk.exe", StringComparison.OrdinalIgnoreCase);
            bool cli = String.Equals(name, "FlokyCli.exe", StringComparison.OrdinalIgnoreCase);
            string[] config = File.ReadAllLines(Path.Combine(dir, sdk ? "sdk.txt" : cli ? "cli.txt" : "agent.txt"));
            if (config.Length != 4 || !Regex.IsMatch(config[0], "^[a-p]{32}$") ||
                args.Length == 0 || args[0] != "chrome-extension://" + config[0] + "/" ||
                !File.Exists(config[1]) || !File.Exists(config[2]) ||
                String.IsNullOrEmpty(config[3]) || (sdk && !File.Exists(config[3]))) return 1;
            var start = new ProcessStartInfo(config[1], "\"" + config[2] + "\"" + (sdk || cli ? " " + args[0] : "")) {
                WorkingDirectory = dir, UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardInput = true, RedirectStandardOutput = true
            };
            using (Process node = Process.Start(start)) {
                var input = new Thread(() => {
                    try {
                        using (var child = node.StandardInput.BaseStream) {
                            Relay(Console.OpenStandardInput(), child);
                        }
                    } catch (IOException) {} catch (InvalidOperationException) {}
                });
                input.IsBackground = true;
                input.Start();
                try {
                    Relay(node.StandardOutput.BaseStream, Console.OpenStandardOutput());
                } finally {
                    if (!node.WaitForExit(3000)) node.Kill();
                }
                return node.ExitCode;
            }
        } catch (IOException) { return 1; }
          catch (UnauthorizedAccessException) { return 1; }
          catch (System.ComponentModel.Win32Exception) { return 1; }
    }
}
