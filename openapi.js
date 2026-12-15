const itemSchema = {
    $ref: '#/components/schemas/Item'
};

const errorSchema = {
    $ref: '#/components/schemas/Error'
};

const errorDescriptions = {
    400: 'Некоректні вхідні дані',
    404: 'Ресурс не знайдено',
    405: 'Метод не підтримується',
    413: 'Перевищено допустимий розмір',
    415: 'Непідтримуваний формат',
    500: 'Внутрішня помилка сервера'
};

function errors(...codes) {
    return Object.fromEntries(
        codes.map(code => [
            code,
            {
                description: errorDescriptions[code],
                content: {
                    'application/json': {
                        schema: errorSchema
                    }
                }
            }
        ])
    );
}

function jsonResponse(description, schema) {
    return {
        description,
        content: {
            'application/json': { schema }
        }
    };
}

function htmlResponse(description) {
    return {
        description,
        content: {
            'text/html': {
                schema: { type: 'string' }
            }
        }
    };
}

function requestBody(type, schema) {
    return {
        required: true,
        content: {
            [type]: { schema }
        }
    };
}

const idParameter = {
    name: 'id',
    in: 'path',
    required: true,
    description: 'Ідентифікатор речі',
    schema: {
        type: 'integer',
        minimum: 1,
        maximum: 2147483647
    },
    example: 2
};

const photoSchema = {
    type: 'string',
    format: 'binary',
    description: 'JPEG, PNG або WebP, до 5 МіБ'
};

const openapi = {
    openapi: '3.0.3',

    info: {
        title: 'Сервіс інвентаризації',
        version: '1.0.0',
        description:
            'Лабораторна робота № 7. REST API для обліку речей. ' +
            'Непідтримувані методи повертають 405 із заголовком Allow. ' +
            'Невідомі маршрути повертають 404.'
    },

    servers: [
        { url: '/' }
    ],

    paths: {
        '/api/items': {
            get: {
                summary: 'Отримати всі речі',
                tags: ['Речі'],
                responses: {
                    200: jsonResponse('Список речей', {
                        type: 'array',
                        items: itemSchema
                    }),
                    ...errors(500)
                }
            },

            post: {
                summary: 'Зареєструвати річ',
                tags: ['Речі'],

                requestBody: requestBody(
                    'multipart/form-data',
                    {
                        type: 'object',
                        required: ['inventory_name'],
                        properties: {
                            inventory_name: {
                                type: 'string',
                                minLength: 1,
                                maxLength: 255,
                                example: 'Ноутбук ASUS'
                            },
                            description: {
                                type: 'string',
                                example: 'Ноутбук кафедри'
                            },
                            photo: photoSchema
                        }
                    }
                ),

                responses: {
                    201: {
                        ...jsonResponse(
                            'Річ створено',
                            itemSchema
                        ),
                        headers: {
                            Location: {
                                schema: { type: 'string' },
                                description: 'Шлях до створеної речі'
                            }
                        }
                    },
                    ...errors(400, 413, 415, 500)
                }
            }
        },

        '/api/items/{id}': {
            parameters: [idParameter],

            get: {
                summary: 'Отримати річ за ID',
                tags: ['Речі'],
                responses: {
                    200: jsonResponse('Знайдена річ', itemSchema),
                    ...errors(400, 404, 500)
                }
            },

            patch: {
                summary: 'Оновити назву або опис речі',
                tags: ['Речі'],

                requestBody: requestBody(
                    'application/json',
                    {
                        type: 'object',
                        minProperties: 1,
                        additionalProperties: false,
                        properties: {
                            name: {
                                type: 'string',
                                minLength: 1,
                                maxLength: 255,
                                example: 'ASUS Monitor'
                            },
                            description: {
                                type: 'string',
                                example: 'Оновлений опис'
                            }
                        }
                    }
                ),

                responses: {
                    200: jsonResponse('Річ оновлено', itemSchema),
                    ...errors(400, 404, 413, 415, 500)
                }
            },

            delete: {
                summary: 'Видалити річ',
                tags: ['Речі'],
                responses: {
                    204: {
                        description: 'Річ видалено'
                    },
                    ...errors(400, 404, 500)
                }
            }
        },

        '/api/items/{id}/photo': {
            parameters: [idParameter],

            get: {
                summary: 'Отримати фотографію речі',
                tags: ['Фотографії'],
                responses: {
                    200: {
                        description: 'Фотографія речі',
                        headers: {
                            'Content-Disposition': {
                                schema: {
                                    type: 'string',
                                    example: 'inline'
                                }
                            }
                        },
                        content: {
                            'image/jpeg': {
                                schema: photoSchema
                            },
                            'image/png': {
                                schema: photoSchema
                            },
                            'image/webp': {
                                schema: photoSchema
                            }
                        }
                    },
                    ...errors(400, 404, 500)
                }
            },

            put: {
                summary: 'Замінити фотографію речі',
                tags: ['Фотографії'],

                requestBody: requestBody(
                    'multipart/form-data',
                    {
                        type: 'object',
                        required: ['photo'],
                        properties: {
                            photo: photoSchema
                        }
                    }
                ),

                responses: {
                    204: {
                        description: 'Фотографію замінено'
                    },
                    ...errors(400, 404, 413, 415, 500)
                }
            }
        },

        '/register': {
            get: {
                summary: 'Відкрити форму реєстрації',
                tags: ['HTML-форми'],
                responses: {
                    200: htmlResponse('Форма реєстрації'),
                    ...errors(500)
                }
            }
        },

        '/search': {
            get: {
                summary: 'Відкрити форму пошуку',
                tags: ['HTML-форми'],
                responses: {
                    200: htmlResponse('Форма пошуку'),
                    ...errors(500)
                }
            },

            post: {
                summary: 'Знайти річ через HTML-форму',
                tags: ['HTML-форми'],

                requestBody: requestBody(
                    'application/x-www-form-urlencoded',
                    {
                        type: 'object',
                        required: ['id'],
                        properties: {
                            id: {
                                type: 'integer',
                                minimum: 1,
                                maximum: 2147483647,
                                example: 2
                            },
                            includePhoto: {
                                type: 'string',
                                enum: ['on'],
                                description:
                                    'Передається, якщо прапорець увімкнено'
                            }
                        }
                    }
                ),

                responses: {
                    200: htmlResponse('Результат пошуку'),
                    ...errors(400, 404, 413, 415, 500)
                }
            }
        },

        '/docs/': {
            get: {
                summary: 'Документація Swagger UI',
                tags: ['Документація'],
                responses: {
                    200: htmlResponse('Swagger UI')
                }
            }
        }
    },

    components: {
        schemas: {
            Item: {
                type: 'object',
                required: [
                    'id',
                    'name',
                    'description',
                    'photoUrl'
                ],
                properties: {
                    id: {
                        type: 'integer',
                        example: 2
                    },
                    name: {
                        type: 'string',
                        example: 'ASUS OLED Monitor'
                    },
                    description: {
                        type: 'string',
                        example: 'OLED monitor'
                    },
                    photoUrl: {
                        type: 'string',
                        nullable: true,
                        example: '/api/items/2/photo'
                    }
                }
            },

            Error: {
                type: 'object',
                required: ['error'],
                properties: {
                    error: {
                        type: 'string',
                        example: 'Item not found'
                    }
                }
            }
        }
    }
};

// Документування HEAD для всіх GET-маршрутів
for (const route of Object.values(openapi.paths)) {
    if (route.get) {
        route.head = {
            summary: route.get.summary + ' (HEAD)',
            tags: route.get.tags,
            responses: Object.fromEntries(
                Object.entries(route.get.responses).map(
                    ([code, response]) => [
                        code,
                        {
                            description: response.description,
                            ...(response.headers
                                ? { headers: response.headers }
                                : {})
                        }
                    ]
                )
            )
        };
    }
}

export default openapi;