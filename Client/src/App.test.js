import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import App from "./App";
import Editor from "./component/Editor";
import CodeMirror from "codemirror";

jest.mock("agora-rtc-sdk-ng", () => ({}));
jest.mock("codemirror", () => ({ fromTextArea: jest.fn() }));
jest.mock("codemirror/mode/javascript/javascript", () => ({}));
jest.mock("codemirror/addon/edit/closetag", () => ({}));
jest.mock("codemirror/addon/edit/closebrackets", () => ({}));

afterEach(() => { delete global.fetch; });

test("logged out visitor reaches login", async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: false });
  render(<MemoryRouter><App /></MemoryRouter>);
  expect(await screen.findByRole("button", { name: "Login" })).toBeInTheDocument();
});

test("run sends input once, preserves output, recovers and cleans up", async () => {
  const socket = { on: jest.fn(), off: jest.fn() };
  const editor = { getValue: () => "print(input())", setSize: jest.fn(),
    on: jest.fn(), off: jest.fn(), toTextArea: jest.fn() };
  CodeMirror.fromTextArea.mockReturnValue(editor);
  const { unmount } = render(<Editor lang="Python" roomId="abc"
    socketRef={{ current: socket }} onCodeChange={jest.fn()} />);
  let finish;
  global.fetch = jest.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ ok: false, json: async () => ({ output: "partial", error: "Time Limit Exceeded" }) })
    .mockImplementationOnce(() => new Promise(() => {}));
  fireEvent.change(screen.getByLabelText("Input"), { target: { value: "42" } });
  const run = screen.getByRole("button");
  fireEvent.click(run);
  fireEvent.click(run);
  expect(run).toBeDisabled();
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({
    input: "42", lang: "Python", code: "print(input())"
  });
  finish({ ok: true, json: async () => ({ output: " 42\n" }) });

  const output = screen.getByPlaceholderText(/Your output/);
  await screen.findByTitle("Run Code");
  expect(output.value).toBe(" 42\n");
  fireEvent.click(run);
  await screen.findByDisplayValue(/Unable to connect/);
  fireEvent.click(run);
  await screen.findByDisplayValue(/Time Limit Exceeded/);
  expect(output.value).toBe("partial\nTime Limit Exceeded");
  fireEvent.click(run);
  unmount();
  expect(global.fetch.mock.calls[3][1].signal.aborted).toBe(true);
  expect(socket.off).toHaveBeenCalledWith("code-change", socket.on.mock.calls[0][1]);
  expect(editor.toTextArea).toHaveBeenCalled();
});
