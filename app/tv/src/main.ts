// Starts the TV app. The stand-ins for features Chromium 79 lacks load first.
import './polyfills.ts';
import '@fontsource-variable/geist';
import './app.css';
import { mount } from 'svelte';
import App from './App.svelte';

mount(App, { target: document.getElementById('app')! });
