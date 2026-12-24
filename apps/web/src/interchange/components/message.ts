import { ExchangeError } from "../types";

/** What to tell the person. Only our own errors are worded for them. */
export const messageOf = (error: unknown) =>
	error instanceof ExchangeError ? error.message : "Something went wrong. Please try again.";
