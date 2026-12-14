// Chrome launches one native host for a panel. Accept exactly one local
// client, then exit when either end closes. No network listener or log file.
using System;
using System.IO;
using System.IO.Pipes;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

class Bridge {
    const int MaxResponse = 256 * 1024;
    static readonly Stream Chrome = Console.OpenStandardOutput();

    static void Send(byte[] data, int count) {
        Chrome.Write(BitConverter.GetBytes(count), 0, 4);
        Chrome.Write(data, 0, count);
        Chrome.Flush();
    }

    static void Listen(NamedPipeServerStream pipe) {
        try {
            pipe.WaitForConnection();
            // UTF-8, including a bounded one-line annotation proposal.
            byte[] line = new byte[16 * 1024];
            int count = 0, b;
            while ((b = pipe.ReadByte()) >= 0) {
                if (b == '\n') {
                    if (count == 0) break;
                    Send(line, count);
                    count = 0;
                } else {
                    if (count == line.Length || b < 32) break;
                    line[count++] = (byte)b;
                }
            }
        } catch (IOException) {} catch (ObjectDisposedException) {}
        Environment.Exit(0);
    }

    static int Main(string[] args) {
        try {
            string[] config = File.ReadAllLines(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "bridge.txt"));
            if (config.Length != 2 || !Regex.IsMatch(config[0], "^[a-p]{32}$") ||
                !Regex.IsMatch(config[1], "^[a-f0-9]{32}$") || args.Length == 0 ||
                args[0] != "chrome-extension://" + config[0] + "/") return 1;

            var acl = new PipeSecurity();
            acl.SetAccessRuleProtection(true, false);
            acl.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.NetworkSid, null),
                PipeAccessRights.FullControl, AccessControlType.Deny));
            acl.AddAccessRule(new PipeAccessRule(WindowsIdentity.GetCurrent().User,
                PipeAccessRights.FullControl, AccessControlType.Allow));
            using (var pipe = new NamedPipeServerStream("floky-" + config[1], PipeDirection.InOut, 1,
                PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 4096, 4096, acl))
            using (var input = new BinaryReader(Console.OpenStandardInput())) {
                var ready = Encoding.ASCII.GetBytes("{\"type\":\"ready\"}");
                Send(ready, ready.Length);
                new Thread(() => Listen(pipe)) { IsBackground = true }.Start();
                while (true) {
                    int size = input.ReadInt32();
                    if (size < 1 || size > MaxResponse || !pipe.IsConnected) return 1;
                    byte[] data = input.ReadBytes(size);
                    if (data.Length != size || Array.IndexOf(data, (byte)'\n') >= 0 ||
                        Array.IndexOf(data, (byte)'\r') >= 0) return 1;
                    pipe.Write(data, 0, size);
                    pipe.WriteByte(10);
                    pipe.Flush();
                }
            }
        } catch (EndOfStreamException) { return 0; }
          catch (IOException) { return 1; }
          catch (UnauthorizedAccessException) { return 1; }
    }
}
