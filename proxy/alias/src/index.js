export default {
  fetch(request, env) {
    return env.MAIN.fetch(request);
  },
};
