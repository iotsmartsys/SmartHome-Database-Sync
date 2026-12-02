const axios = require('axios');
const { api_url } = require('../../utils/config');

const httpClient = axios.create({
  timeout: 15000,
  baseURL: api_url,
  headers: {
    'Content-Type': 'application/json',
  },
  maxBodyLength: Infinity,
});

module.exports = httpClient;
