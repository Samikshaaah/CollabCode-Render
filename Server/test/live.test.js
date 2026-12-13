const { test } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");

const cases = [
    ["Cpp", '#include <iostream>\nint main(){std::cout<<"Hello World\\n";}', "", 3, "Hello World\n"],
    ["Cpp", "#include <iostream>\nint main(){int a,b;std::cin>>a>>b;std::cout<<a+b;}", "7 8\n", 3, "15"],
    ["Cpp", "int main(){oops;}", "", 6],
    ["Cpp", "int main(){for(;;){}}", "", 5],
    ["C", '#include <stdio.h>\nint main(){puts("Hello World");}', "", 3, "Hello World\n"],
    ["C", '#include <stdio.h>\nint main(){int n;scanf("%d",&n);printf("%d",n*2);}', "21\n", 3, "42"],
    ["Java", 'public class Main {public static void main(String[] args){System.out.println("Hello World");}}', "", 3, "Hello World\n"],
    ["Java", "import java.util.Scanner; public class Main {public static void main(String[] args){System.out.print(new Scanner(System.in).nextInt()*2);}}", "11\n", 3, "22"],
    ["Java", "public class Main { invalid }", "", 6],
    ["Python", "print('Hello World')", "", 3, "Hello World\n"],
    ["Python", "print(input())", "  a  b  \n", 3, "  a  b  \n"],
    ["Python", "print(1/0)", "", 11],
    ["Python", "while True: pass", "", 5],
    ["Python", "import time;time.sleep(2);print('done')", "", 3, "done\n"]
];

test("Live Judge0 via authenticated /compile", { skip: !process.env.LIVE_JUDGE0 }, async t => {
    process.env.JWT_SECRET = require("crypto").randomUUID();
    const server = require("../index");
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    t.after(() => server.close());
    const cookie = "token=" + jwt.sign({userId:"test"}, process.env.JWT_SECRET);
    for (const [lang, code, input, status, output] of cases) {
        await t.test(lang + " expected " + status + " " + (output || "").trim(), async () => {
            const response = await fetch("http://127.0.0.1:" + server.address().port + "/compile", {
                method: "POST", headers: { cookie, "Content-Type": "application/json" },
                body: JSON.stringify({ lang, code, input })
            });
            const data = await response.json();
            assert.equal(data.status, status, JSON.stringify(data));
            if (status === 3) assert.equal(data.output, output);
            else assert.ok(data.error);
        });
    }
});
