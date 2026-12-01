import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Remove what each test drew, so the next test starts from a clean page.
afterEach(() => cleanup());
